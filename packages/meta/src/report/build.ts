// One call from the store to a complete, JSON-serializable report: the input to the Markdown brief, the
// HTML dashboard and anything else (a Discord bot, the game client) that wants the numbers.
import { resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { buildSnapshot, type ArchetypeStats } from '../analysis/meta'
import { archetypeCards, cardTrends, type CardTrend } from '../analysis/cardTrends'
import { axisReport, findHoles, type AxisReport, type Hole } from '../analysis/holes'
import { buildMatrix, fieldEV, matchupEvidence, type FieldEV } from '../analysis/matchups'
import { prepCandidate, type PrepCandidate } from '../analysis/prep'
import { classifyDeck } from '../analysis/archetypes'
import { CONFIG_DIR, type MetaConfig } from '../config'
import { parseDeckText } from '../sources/manual'
import { psoInfo } from '../sources/pso'
import type { DeckList, MetaStore } from '../types'

export interface Report {
  generatedAt: string
  asOf: string
  target: MetaConfig['targetEvent']
  window: { from: string; to: string }
  /** momentum compares results from this date on with the ones before */
  recentFrom: string
  settings: Pick<MetaConfig, 'halfLifeDays' | 'windowDays' | 'recentDays' | 'tierWeights' | 'projection' | 'matchWeights'>
  totals: { events: number; decks: number; players: number; byTier: Record<string, number>; withMatches: number; articles: number }
  sources: { name: string; detail: string }[]
  archetypes: (Omit<ArchetypeStats, 'variants'> & { variants: { label: string; lists: number; distinctive: string[] }[]; core: { card: string; rate: number; avg: number }[]; flex: { card: string; rate: number; avg: number }[]; sampleDeck?: { url?: string; player: string; event: string; placement?: number } })[]
  matrix: { keys: string[]; names: string[]; p: number[][]; n: number[][]; real: number[][] }
  ev: FieldEV[]
  axes: AxisReport[]
  holes: Hole[]
  cards: CardTrend[]
  prep: PrepCandidate[]
  events: { id: string; name: string; date: string; tier: string; players?: number; decks: number; url?: string; source: string }[]
  articles: { title: string; url: string; date: string; source: string; mentions: string[] }[]
  /** how current the data is; `stale` drives the warning banner */
  freshness: Freshness
  warnings: string[]
}

export interface Freshness {
  newestEvent: string | null
  daysSinceNewestEvent: number | null
  eventsStale: boolean
  psoReleasedThrough: string
  psoFrom: string
  daysSincePso: number
  psoStale: boolean
  stale: boolean
}

const daysFrom = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / 86400000)

/** How old the newest tournament result and the PSO release are, as of `asOf`. */
export function freshness(newestEvent: string | null, asOf: string, cfg: Pick<MetaConfig, 'staleAfterDays' | 'psoStaleAfterDays'>): Freshness {
  const p = psoInfo()
  const daysEv = newestEvent ? daysFrom(newestEvent, asOf) : null
  const daysPso = daysFrom(p.releasedThrough, asOf)
  const eventsStale = daysEv === null || daysEv > cfg.staleAfterDays
  const psoStale = daysPso > cfg.psoStaleAfterDays
  return { newestEvent, daysSinceNewestEvent: daysEv, eventsStale, psoReleasedThrough: p.releasedThrough, psoFrom: p.from, daysSincePso: daysPso, psoStale, stale: eventsStale || psoStale }
}

const longDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** The warning lines for stale data, in the words the brief, the dashboard and the site show. */
export function stalenessWarnings(f: Freshness): string[] {
  const out: string[] = []
  if (f.eventsStale) {
    out.push(f.newestEvent
      ? `Stale tournament data: the newest result is from ${longDate(f.newestEvent)} (${f.daysSinceNewestEvent} days ago). The projected field, momentum and card trends describe the meta as of then, and any events since are missing. Add recent events by hand (npm run meta -- import) or wait for the sources to post them.`
      : 'No tournament results in the analysis window.')
  }
  if (f.psoStale) out.push(`Stale online data: the Play Sorcery Online release in use runs through ${longDate(f.psoReleasedThrough)} (${f.daysSincePso} days ago). A newer release is ingested automatically once Realmforge's PSO workflow commits it.`)
  return out
}

function loadCandidateDeck(ref: string | object): DeckList | null {
  if (typeof ref === 'object') return ref as DeckList
  const p = resolve(CONFIG_DIR, ref)
  if (existsSync(p)) {
    const body = readFileSync(p, 'utf8')
    return p.endsWith('.json') ? (JSON.parse(body) as DeckList) : parseDeckText(body, ref).deck
  }
  return null
}

export function buildReport(store: MetaStore, cfg: MetaConfig, asOf: string, candidateDecks: Map<string, DeckList> = new Map()): Report {
  const warnings: string[] = []
  const snap = buildSnapshot(store, cfg, asOf)
  const fresh = freshness(snap.events.map((e) => e.date).sort().at(-1) ?? null, asOf, cfg)
  warnings.push(...stalenessWarnings(fresh))
  if (!snap.weighted.length) warnings.push('No decklists in the analysis window — run `npm run meta -- sync` first.')

  // candidates: listed decks first; otherwise the analysis picks from the top of the field
  const cands: { name: string; deck?: DeckList; key: string; arch: string }[] = []
  for (const c of cfg.candidates) {
    const deck = candidateDecks.get(c.name) ?? loadCandidateDeck(c.deck)
    if (!deck) { warnings.push(`candidate "${c.name}": deck not found (${typeof c.deck === 'string' ? c.deck : 'inline'})`); continue }
    const cl = classifyDeck(deck)
    cands.push({ name: c.name, deck, key: cl.key, arch: cl.name })
    if (!snap.archetypes.some((a) => a.key === cl.key)) {
      // a brew the field hasn't seen: give it a neutral row so the matrix can price it
      snap.archetypes.push({ key: cl.key, name: cl.name, avatar: cl.avatar, elements: cl.elements, named: cl.named, entries: 0, events: 0, topShare: 0, pointsShare: 0, fieldShare: null, wins: 0, top4: 0, top8: 0, finishScore: null, matchWinRate: null, matchGames: 0, pso: null, momentum: 0, recentShare: 0, earlierShare: 0, buzz: 0, projected: 0, strength: 0.5, variants: [], lastSeen: '', bestFinish: null })
    }
  }

  // candidate decks' own logged testing games: their entry ids map to the candidate's archetype
  const extra = new Map<string, string>()
  for (const e of Object.values(store.entries)) {
    const ev = store.events[e.eventId]
    if (ev?.tier === 'testing' && e.deck.avatar) extra.set(e.id, classifyDeck(e.deck, e.archetypeOverride).key)
  }
  const evidence = matchupEvidence(store, snap, cfg, extra)
  const matrixArchs = snap.archetypes.filter((a) => a.projected >= 0.01 || cands.some((c) => c.key === a.key)).slice(0, 24)
  const M = buildMatrix(snap.archetypes, evidence)
  const ev = fieldEV(snap.archetypes.filter((a) => a.projected >= 0.005), M, matrixArchs)
  const trends = cardTrends(snap)
  const axes = axisReport(snap)
  const holes = findHoles(snap, axes, trends, M)

  if (!cands.length) for (const e of ev.slice(0, 3)) cands.push({ name: `${e.name} (top EV)`, key: e.key, arch: e.name })
  const prep = cands.map((c) => prepCandidate(c.name, c.key, c.arch, snap.archetypes, M, axes, trends, cfg.testingHours / Math.max(1, cands.length), c.deck))

  const decksPerEvent = new Map<string, number>()
  for (const w of snap.weighted) decksPerEvent.set(w.event.id, (decksPerEvent.get(w.event.id) ?? 0) + 1)
  const srcCount = new Map<string, number>()
  for (const e of snap.events) srcCount.set(e.source, (srcCount.get(e.source) ?? 0) + 1)
  const sources = [
    ...[...srcCount].map(([name, n]) => ({ name, detail: `${n} events in window` })),
    { name: 'Play Sorcery Online', detail: `${psoInfo().totalGames.toLocaleString()} online constructed games, released through ${psoInfo().releasedThrough} (data: playsorceryonline.com; ${psoInfo().from})` },
  ]
  const archOut = snap.archetypes.filter((a) => a.projected >= 0.004 || a.entries > 0).map((a) => {
    const { core, flex } = archetypeCards(snap, a.key)
    const sample = snap.weighted.filter((w) => w.arch.key === a.key).sort((x, y) => (x.entry.placement ?? 99) - (y.entry.placement ?? 99) || y.event.date.localeCompare(x.event.date))[0]
    return {
      ...a,
      variants: a.variants.map((v) => ({ label: v.label, lists: v.entries.length, distinctive: v.distinctive })),
      core: core.slice(0, 18), flex: flex.slice(0, 14),
      sampleDeck: sample ? { url: sample.entry.deckUrl, player: sample.entry.player, event: sample.event.name, placement: sample.entry.placement } : undefined,
    }
  })
  return {
    generatedAt: new Date().toISOString(), asOf, target: cfg.targetEvent, window: snap.window, recentFrom: snap.recentFrom,
    settings: { halfLifeDays: cfg.halfLifeDays, windowDays: cfg.windowDays, recentDays: cfg.recentDays, tierWeights: cfg.tierWeights, projection: cfg.projection, matchWeights: cfg.matchWeights },
    totals: snap.totals, sources,
    archetypes: archOut,
    matrix: {
      keys: matrixArchs.map((a) => a.key), names: matrixArchs.map((a) => a.name),
      p: matrixArchs.map((a) => matrixArchs.map((b) => M.get(a.key)!.get(b.key)!.p)),
      n: matrixArchs.map((a) => matrixArchs.map((b) => M.get(a.key)!.get(b.key)!.n)),
      real: matrixArchs.map((a) => matrixArchs.map((b) => M.get(a.key)!.get(b.key)!.real)),
    },
    ev, axes, holes, cards: trends.slice(0, 250), prep: prep.map((p) => ({ ...p, deck: undefined })),
    events: snap.events.sort((a, b) => b.date.localeCompare(a.date)).map((e) => ({ id: e.id, name: e.name, date: e.date, tier: e.tier, players: e.players, decks: decksPerEvent.get(e.id) ?? 0, url: e.url, source: e.source })),
    articles: Object.values(store.articles).filter((a) => a.date >= snap.window.from && a.date <= asOf).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40)
      .map((a) => ({ title: a.title, url: a.url, date: a.date, source: a.source, mentions: a.mentions.slice(0, 8).map((m) => m.card ?? m.avatar!) })),
    freshness: fresh,
    warnings,
  }
}

