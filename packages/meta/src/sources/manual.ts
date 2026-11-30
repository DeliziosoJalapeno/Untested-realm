// Hand-entered data — the source that covers what no website publishes: the 6-player Tuesday local, a
// teammate's notes from a regional (who played what, round by round), and the team's own testing logs.
// Two formats, both meant to be typed in a spreadsheet or text editor:
//
// 1. JSON (one event per file)
//    {
//      "event":   { "name": "Tuesday Constructed @ Dice City", "date": "2026-11-25", "tier": "local", "players": 7 },
//      "entries": [ { "player": "Ana", "placement": 1, "record": "3-0", "deck": "<deck>" , "archetype": "optional override" } ],
//      "matches": [ { "round": 1, "a": "Ana", "b": "Ben", "result": "A" } ]       // A | B | draw
//    }
//    "<deck>" is any of: a sorcerytcg.com / sorcerycard.io deck link, a path to a .txt/.json decklist,
//    an inline DeckList object, or a plain-text list ("3 Firebolts" per line, optional section headers).
//
// 2. CSV (results.csv): event,date,tier,players,player,placement,record,deck[,archetype]
//    and (pairings.csv): event,date,round,player,opponent,result   (result from `player`'s side: W/L/D)
//    Rows of one file may span many events; events are keyed by name + date.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { findCard } from '../../../shared/src/cards/db'
import { canonical } from '../cards'
import type { DeckList, EventTier, MatchRecord, MetaEntry, MetaEvent, MetaMatch, MatchResult } from '../types'
import { TIERS } from '../types'

export const SOURCE = 'manual'

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Parse a plain-text decklist. Understands "3 Firebolts", "3x Firebolts", "Firebolts x3", section headers
 *  (Avatar / Spellbook / Atlas / Sites / Sideboard / Collection / Maybeboard), and with no headers files
 *  each card by its type. Unknown names are kept (and reported) rather than dropped. */
export function parseDeckText(text: string, name = 'Imported deck'): { deck: DeckList; unknown: string[] } {
  const deck: DeckList = { name, avatar: '', spellbook: {}, atlas: {} }
  const collection: Record<string, number> = {}
  const unknown: string[] = []
  let section: 'auto' | 'avatar' | 'atlas' | 'collection' | 'skip' = 'auto'
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$|#.*$/, '').trim()
    if (!line) continue
    const header = line.toLowerCase().replace(/[:\s]*\(?\d*\)?\s*$/, '').trim()
    if (/^avatars?$/.test(header)) { section = 'avatar'; continue }
    if (/^(spellbook|spells|main|maindeck|deck|minions?|magics?|artifacts?|auras?)$/.test(header)) { section = 'auto'; continue }
    if (/^(atlas|sites?)$/.test(header)) { section = 'atlas'; continue }
    if (/^(sideboard|collection|side)$/.test(header)) { section = 'collection'; continue }
    if (/^(maybeboard|maybe|considering)$/.test(header)) { section = 'skip'; continue }
    if (section === 'skip') continue
    let n = 1, card = line
    let m = line.match(/^(\d+)\s*x?\s+(.+)$/i)
    if (m) { n = Number(m[1]); card = m[2] } else if ((m = line.match(/^(.+?)\s+x\s*(\d+)$/i))) { card = m[1]; n = Number(m[2]) }
    card = canonical(card.replace(/\s*\(.*\)\s*$/, ''))
    const def = findCard(card)
    if (!def) unknown.push(card)
    if (section === 'avatar' || (section === 'auto' && def?.type === 'Avatar')) { deck.avatar = card; continue }
    if (section === 'collection') { collection[card] = (collection[card] ?? 0) + n; continue }
    const bucket = section === 'atlas' || def?.type === 'Site' ? deck.atlas : deck.spellbook
    bucket[card] = (bucket[card] ?? 0) + n
  }
  if (Object.keys(collection).length) deck.collection = collection
  return { deck, unknown }
}

export function parseRecord(r: unknown): MatchRecord | undefined {
  if (r && typeof r === 'object') return r as MatchRecord
  const m = String(r ?? '').match(/^\s*(\d+)\s*[-–/]\s*(\d+)(?:\s*[-–/]\s*(\d+))?\s*$/)
  return m ? { wins: +m[1], losses: +m[2], draws: +(m[3] ?? 0) } : undefined
}

function parseTier(t: unknown): EventTier {
  const s = String(t ?? 'local').toLowerCase().trim()
  return (TIERS as readonly string[]).includes(s) ? (s as EventTier) : s.startsWith('reg') ? 'regional' : s.startsWith('prem') || s.startsWith('major') ? 'premier' : 'local'
}

/** Resolve a deck reference that needs no network (inline object, file, text). Links are left to the
 *  caller (returned as `url`), which fetches them with the right source adapter. */
export function resolveLocalDeck(ref: unknown, baseDir: string, name: string): { deck?: DeckList; url?: string; unknown: string[] } {
  if (ref && typeof ref === 'object') return { deck: ref as DeckList, unknown: [] }
  const s = String(ref ?? '').trim()
  if (!s) return { unknown: [] }
  if (/^https?:\/\//i.test(s)) return { url: s, unknown: [] }
  const path = isAbsolute(s) ? s : resolve(baseDir, s)
  if (/\.(txt|json|dek)$/i.test(s) && existsSync(path)) {
    const body = readFileSync(path, 'utf8')
    if (path.endsWith('.json')) return { deck: JSON.parse(body) as DeckList, unknown: [] }
    return parseDeckText(body, name)
  }
  // inline text with newlines or "; " separated cards
  return parseDeckText(s.replace(/;\s*/g, '\n'), name)
}

export interface ManualImport {
  events: MetaEvent[]
  entries: MetaEntry[]
  matches: MetaMatch[]
  /** entries whose deck is a link: the CLI fetches these and fills `deck` in */
  pendingLinks: { entryId: string; url: string }[]
  warnings: string[]
}

interface JsonEventFile {
  event: { name: string; date: string; tier?: string; players?: number; country?: string; url?: string; id?: string; kind?: 'tournament' | 'testing' }
  entries: { player: string; placement?: number; record?: string | MatchRecord; deck?: unknown; archetype?: string }[]
  matches?: { round?: number; a: string; b: string; result: string; games?: { a: number; b: number; draws?: number } }[]
}

const result = (r: string): MatchResult | null => {
  const s = r.trim().toUpperCase()
  return s === 'A' || s === 'W' ? 'A' : s === 'B' || s === 'L' ? 'B' : s === 'D' || s === 'DRAW' || s === 'T' ? 'draw' : null
}

export function importJson(file: JsonEventFile, baseDir: string): ManualImport {
  const out: ManualImport = { events: [], entries: [], matches: [], pendingLinks: [], warnings: [] }
  const ev = file.event
  if (!ev?.name || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date ?? '')) throw new Error('event.name and event.date (YYYY-MM-DD) are required')
  const testing = ev.kind === 'testing' || parseTier(ev.tier) === 'testing'
  const id = ev.id ?? `${SOURCE}:${slug(ev.name)}-${ev.date}`
  out.events.push({
    id, source: SOURCE, name: ev.name, date: ev.date, tier: testing ? 'testing' : parseTier(ev.tier), format: 'constructed',
    players: ev.players ?? file.entries.length, country: ev.country, url: ev.url,
    fullStandings: (ev.players ?? file.entries.length) <= file.entries.length, fetchedAt: new Date().toISOString(),
  })
  const byPlayer = new Map<string, string>()
  for (const e of file.entries) {
    const entryId = `${id}#${slug(e.player)}`
    byPlayer.set(e.player.toLowerCase(), entryId)
    const r = resolveLocalDeck(e.deck, baseDir, `${e.player} — ${ev.name}`)
    if (r.unknown.length) out.warnings.push(`${e.player}: unknown cards ${r.unknown.join(', ')}`)
    out.entries.push({
      id: entryId, eventId: id, player: e.player, placement: e.placement, record: parseRecord(e.record),
      deck: r.deck ?? { name: `${e.player} — ${ev.name}`, avatar: '', spellbook: {}, atlas: {} },
      deckUrl: r.url, archetypeOverride: e.archetype,
    })
    if (r.url) out.pendingLinks.push({ entryId, url: r.url })
  }
  for (const [i, m] of (file.matches ?? []).entries()) {
    const a = byPlayer.get(m.a.toLowerCase()), b = byPlayer.get(m.b.toLowerCase()), res = result(m.result)
    if (!a || !b || !res) { out.warnings.push(`match ${i + 1}: unknown player or result (${m.a} vs ${m.b}: ${m.result})`); continue }
    out.matches.push({ id: `${id}~${m.round ?? i + 1}~${[a, b].sort().join('~')}`, eventId: id, round: m.round, a, b, result: res, kind: testing ? 'testing' : 'tournament', games: m.games })
  }
  return out
}

/** Minimal RFC-4180 CSV reader (quoted fields, embedded commas/newlines). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []
  let row: string[] = [], field = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ } else if (c === '"') q = false; else field += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = '' }
    else field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()))
  if (!head) return []
  const keys = head.map((h) => h.trim().toLowerCase())
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])))
}

/** results.csv and/or pairings.csv rows → events (grouped by name+date), entries and matches. */
export function importCsv(text: string, baseDir: string): ManualImport {
  const rows = parseCsv(text)
  if (!rows.length) return { events: [], entries: [], matches: [], pendingLinks: [], warnings: ['empty CSV'] }
  const isPairings = 'opponent' in rows[0] && 'round' in rows[0]
  const groups = new Map<string, Record<string, string>[]>()
  for (const r of rows) {
    const key = `${r.event}|${r.date}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const out: ManualImport = { events: [], entries: [], matches: [], pendingLinks: [], warnings: [] }
  for (const [, rs] of groups) {
    const f = rs[0]
    const file: JsonEventFile = {
      event: { name: f.event, date: f.date, tier: f.tier, players: f.players ? Number(f.players) : undefined },
      entries: [], matches: [],
    }
    if (isPairings) {
      const players = new Set<string>()
      const seen = new Set<string>()
      for (const r of rs) {
        players.add(r.player); players.add(r.opponent)
        const key = [r.round, ...[r.player, r.opponent].sort()].join('|')
        if (seen.has(key)) continue // the same match entered from both sides
        seen.add(key)
        file.matches!.push({ round: Number(r.round) || undefined, a: r.player, b: r.opponent, result: r.result })
      }
      file.entries = [...players].map((p) => ({ player: p }))
      const imp = importJson(file, baseDir)
      // a pairings file only adds matches; its entries/event already exist from results.csv
      out.matches.push(...imp.matches)
      out.warnings.push(...imp.warnings)
      out.events.push(...imp.events.map((e) => ({ ...e, players: undefined, fullStandings: undefined })))
    } else {
      file.entries = rs.map((r) => ({ player: r.player, placement: r.placement ? Number(r.placement) : undefined, record: r.record, deck: r.deck, archetype: r.archetype || undefined }))
      const imp = importJson(file, baseDir)
      for (const k of ['events', 'entries', 'matches', 'pendingLinks', 'warnings'] as const) (out[k] as unknown[]).push(...imp[k])
    }
  }
  return out
}

export function importFile(path: string): ManualImport {
  const body = readFileSync(path, 'utf8')
  const dir = dirname(path)
  if (path.endsWith('.csv')) return importCsv(body, dir)
  return importJson(JSON.parse(body) as JsonEventFile, dir)
}
