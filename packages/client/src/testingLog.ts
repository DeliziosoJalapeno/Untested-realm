// The Meta Lab testing log, client side: what you've tested WITH and AGAINST, game by game.
// Kept in this browser, and merged with your account when you're signed in (the server keeps the union
// of every device's games: see packages/server/src/testingLog.ts). Games against the computer are
// logged automatically when they end, unless you turn that off.
import type { DeckList } from '@sorcery/shared'
import * as auth from './auth'

export type Venue = 'realmforge-bot' | 'realmforge-online' | 'paper' | 'pso' | 'other'
export const VENUE_LABEL: Record<Venue, string> = {
  'realmforge-bot': 'Realmforge vs computer', 'realmforge-online': 'Realmforge online', paper: 'Paper', pso: 'Play Sorcery Online', other: 'Other',
}

export interface TestGame {
  id: string
  at: number
  updatedAt: number
  deleted?: boolean
  myDeck: string
  myArchetype: string
  oppArchetype: string
  oppDeck?: string
  result: 'W' | 'L' | 'D'
  onPlay?: boolean | null
  venue: Venue
  notes?: string
  auto?: boolean
  /** voided: kept in the history (with the reason) but left out of every record and target */
  void?: string
  /** changed by hand after it was logged */
  edited?: boolean
}

export type FocusRole = 'primary' | 'secondary' | 'experiment'
export interface FocusDeck { deck: string; archetype: string; role: FocusRole }

export interface TestingLog { games: TestGame[]; focus?: FocusDeck[]; focusUpdatedAt?: number }

const KEY = 'sorcery-testing-log'
const AUTO_KEY = 'sorcery-testing-autolog'

export function loadLog(): TestingLog {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (v && Array.isArray(v.games)) return v as TestingLog
  } catch { /* fresh */ }
  return { games: [] }
}

function writeLocal(log: TestingLog) {
  try { localStorage.setItem(KEY, JSON.stringify(log)) } catch { /* storage full or blocked */ }
  listeners.forEach((f) => f(log))
}

const listeners = new Set<(l: TestingLog) => void>()
export function onLogChange(f: (l: TestingLog) => void): () => void { listeners.add(f); return () => listeners.delete(f) }

export const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** Merge two copies: union by id, newest edit wins; the newest focus list wins. Mirrors the server. */
export function mergeLogs(a: TestingLog, b: TestingLog): TestingLog {
  const byId = new Map<string, TestGame>()
  for (const g of [...a.games, ...b.games]) { const cur = byId.get(g.id); if (!cur || g.updatedAt > cur.updatedAt) byId.set(g.id, g) }
  const out: TestingLog = { games: [...byId.values()].sort((x, y) => x.at - y.at) }
  const pick = (b.focusUpdatedAt ?? 0) > (a.focusUpdatedAt ?? 0) ? b : a
  if (pick.focus) { out.focus = pick.focus; out.focusUpdatedAt = pick.focusUpdatedAt }
  return out
}

let pushing: Promise<void> | null = null
/** Send this browser's log to the account and keep the merged result. Best-effort when offline. */
export async function syncLog(): Promise<TestingLog> {
  const local = loadLog()
  if (!auth.isSignedIn()) return local
  if (pushing) await pushing.catch(() => {})
  let merged = local
  pushing = (async () => {
    const r = await fetch('/api/testing-log', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.getToken()}` },
      body: JSON.stringify({ log: local }),
    })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const body = (await r.json()) as { log: TestingLog }
    merged = mergeLogs(loadLog(), body.log) // keep anything logged while the request was in flight
    writeLocal(merged)
  })()
  await pushing.catch(() => {})
  pushing = null
  return merged
}

function save(log: TestingLog) {
  writeLocal(log)
  if (auth.isSignedIn()) void syncLog()
}

export function addGame(g: Omit<TestGame, 'id' | 'updatedAt'>): TestGame {
  const game: TestGame = { ...g, id: newId(), updatedAt: Date.now() }
  const log = loadLog()
  save({ ...log, games: [...log.games, game] })
  return game
}

export function updateGame(id: string, patch: Partial<TestGame>) {
  const log = loadLog()
  save({ ...log, games: log.games.map((g) => (g.id === id ? { ...g, ...patch, id, updatedAt: Date.now() } : g)) })
}

/** Deletion keeps a tombstone so another device's copy doesn't bring the game back. */
export function deleteGame(id: string) { updateGame(id, { deleted: true }) }

/** Void a game (an engine bug, a misclick, a game that didn't count): it stays in the history but leaves
 *  every record. An empty reason restores it. */
export function voidGame(id: string, reason: string) { updateGame(id, { void: reason || undefined }) }

export function setFocus(focus: FocusDeck[]) {
  save({ ...loadLog(), focus, focusUpdatedAt: Date.now() })
}

/** every game still in the history (voided ones included) */
export const liveGames = (log: TestingLog) => log.games.filter((g) => !g.deleted)
/** the games that count toward records, targets and blends */
export const countedGames = (games: TestGame[]) => games.filter((g) => !g.void)

// ---- automatic logging of games against the computer ----

export function autoLogOn(): boolean {
  try { return localStorage.getItem(AUTO_KEY) !== 'off' } catch { return true }
}
export function setAutoLog(on: boolean) { try { localStorage.setItem(AUTO_KEY, on ? 'on' : 'off') } catch { /* ignore */ } }

/** Archetype names for decks, from the server's classifier; falls back to the avatar alone offline. */
export async function classifyDecks(decks: DeckList[]): Promise<string[]> {
  try {
    const r = await fetch('/api/meta/classify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decks: decks.map((d) => ({ name: d.name, avatar: d.avatar, spellbook: d.spellbook, atlas: d.atlas })) }),
    })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const body = (await r.json()) as { archetypes: { archetype: string }[] }
    return body.archetypes.map((a) => a.archetype)
  } catch {
    return decks.map((d) => d.avatar || 'Unknown')
  }
}

/** Called by the app when a game against the computer ends. Seat 0 is the player. */
export async function autoLogBotGame(myDeck: DeckList, botDeck: DeckList, winner: 0 | 1 | null, firstPlayer: 0 | 1, difficulty?: string): Promise<TestGame | null> {
  if (!autoLogOn()) return null
  const [mine, theirs] = await classifyDecks([myDeck, botDeck])
  return addGame({
    at: Date.now(), myDeck: myDeck.name, myArchetype: mine, oppArchetype: theirs, oppDeck: botDeck.name,
    result: winner === 0 ? 'W' : winner === 1 ? 'L' : 'D', onPlay: firstPlayer === 0, venue: 'realmforge-bot', auto: true,
    notes: difficulty ? `computer: ${difficulty}` : undefined,
  })
}

// ---- statistics ----

export interface Record3 { w: number; l: number; d: number; n: number }
export const emptyRec = (): Record3 => ({ w: 0, l: 0, d: 0, n: 0 })
export function add(r: Record3, g: TestGame) { r.n++; if (g.result === 'W') r.w++; else if (g.result === 'L') r.l++; else r.d++ }
export const winRate = (r: Record3) => (r.n ? (r.w + r.d / 2) / r.n : null)

/** Wilson 95% interval for the win rate. */
export function wilson(r: Record3): [number, number] | null {
  if (!r.n) return null
  const z = 1.96, n = r.n, p = (r.w + r.d / 2) / n
  const d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)]
}

/** Your games blended with Meta Lab's estimate: the estimate counts as 6 games, like the matchup matrix. */
export const blended = (r: Record3, prior: number) => (prior * 6 + r.w + r.d / 2) / (6 + r.n)

/** with → against → record */
export function matrix(games: TestGame[], key: (g: TestGame) => string = (g) => g.myArchetype) {
  const m = new Map<string, Map<string, Record3>>()
  for (const g of games) {
    const row = m.get(key(g)) ?? new Map<string, Record3>()
    const r = row.get(g.oppArchetype) ?? emptyRec()
    add(r, g)
    row.set(g.oppArchetype, r)
    m.set(key(g), row)
  }
  return m
}

export function toCsv(games: TestGame[]): string {
  const cols = ['date', 'my_deck', 'my_archetype', 'opponent_archetype', 'opponent_deck', 'result', 'on_play', 'venue', 'notes', 'void'] as const
  const q = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const rows = games.map((g) => [new Date(g.at).toISOString().slice(0, 10), g.myDeck, g.myArchetype, g.oppArchetype, g.oppDeck ?? '', g.result, g.onPlay == null ? '' : g.onPlay ? 'play' : 'draw', g.venue, g.notes ?? '', g.void ?? ''].map(q).join(','))
  return [cols.join(','), ...rows].join('\n') + '\n'
}
