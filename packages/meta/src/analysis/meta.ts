// The metagame snapshot: every decklist classified, weighted by how much it should count, and rolled up
// into per-archetype presence, performance, momentum and a projected share for the target event.
//
// Weighting. An entry counts  recency × tier × size:
//   recency  — half-life decay from the event date (old results fade, never vanish inside the window);
//   tier     — a Grand Contest top 8 says more about a Pro Tour than a 6-player local;
//   size     — a top-8 finish at 120 players is a stronger signal than one at 10 (log scale).
// Two different questions, kept apart:
//   presence    — what people PLAY.  Only events with full standings show this honestly (top-8-only
//                 lists show what made top 8). Small locals usually report everyone, so they matter here.
//   performance — what WINS.  Placement points, finish score (log2 field/placement ≈ rounds above
//                 the median), match win rate when records/pairings exist, and PSO's online win rate.
import { classifyDeck, clusterVariants, defaultName, type Classified, type Variant } from './archetypes'
import { psoArchetypes, psoAvatars, type PsoArchetype } from '../sources/pso'
import type { MetaConfig } from '../config'
import type { MetaEntry, MetaEvent, MetaStore } from '../types'
import { daysBetween, recencyWeight, shrinkRate, sum } from '../util/stats'
import type { Element } from '../cards'

export interface WeightedEntry {
  entry: MetaEntry
  event: MetaEvent
  arch: Classified
  /** recency × tier × size */
  weight: number
  ageDays: number
  /** placement points: 8 win, 6 final, 4 top 4, 2 top 8, 1 top 16, 0.5 otherwise */
  points: number
  /** log2(players / placement) when both are known */
  finish: number | null
}

export interface ArchetypeStats {
  key: string
  name: string
  avatar: string
  elements: Element[]
  named: boolean
  entries: number
  events: number
  /** weighted share of reported decks (all reports: top cuts + full fields) */
  topShare: number
  /** weighted share of placement points */
  pointsShare: number
  /** weighted share in events with full standings (null when there are none) */
  fieldShare: number | null
  wins: number
  top4: number
  top8: number
  /** mean finish score, shrunk toward the population mean */
  finishScore: number | null
  /** match win rate from records and pairings (shrunk), with game count */
  matchWinRate: number | null
  matchGames: number
  pso: PsoArchetype | null
  /** recent weighted share minus earlier weighted share (share points) */
  momentum: number
  recentShare: number
  earlierShare: number
  /** share of article mentions in the recent window */
  buzz: number
  /** projected share of the target event's field */
  projected: number
  /** best estimate of strength against an average field, 0–1 */
  strength: number
  variants: Variant[]
  lastSeen: string
  bestFinish: { placement: number; event: string; date: string } | null
}

export interface MetaSnapshot {
  asOf: string
  config: MetaConfig
  window: { from: string; to: string }
  /** first date counted as "recent" for momentum and card trends */
  recentFrom: string
  events: MetaEvent[]
  weighted: WeightedEntry[]
  archetypes: ArchetypeStats[]
  totals: { events: number; decks: number; players: number; byTier: Record<string, number>; withMatches: number; articles: number }
}

export function placementPoints(p?: number): number {
  if (!p) return 0.5
  return p === 1 ? 8 : p === 2 ? 6 : p <= 4 ? 4 : p <= 8 ? 2 : p <= 16 ? 1 : 0.5
}

export function sizeFactor(players?: number): number {
  if (!players) return 0.8
  return Math.min(1.4, Math.max(0.35, Math.log2(Math.max(2, players)) / Math.log2(32)))
}

/** Start of the "recent" window. Results reach the sources days to weeks after an event, so the window
 *  is anchored on the newest event we hold (not on today), or momentum would read as zero for weeks. */
export function recentCutoff(dates: string[], asOf: string, days: number): string {
  const newest = dates.filter((d) => d <= asOf).sort().at(-1) ?? asOf
  return new Date(Date.parse(newest) - days * 86400000).toISOString().slice(0, 10)
}

export function buildSnapshot(store: MetaStore, cfg: MetaConfig, asOf: string): MetaSnapshot {
  const from = new Date(Date.parse(asOf) - cfg.windowDays * 86400000).toISOString().slice(0, 10)
  // testing logs and self-play (tier weight 0) feed matchups only, never the field
  const events = Object.values(store.events).filter((e) => e.date >= from && e.date <= asOf && e.format === 'constructed' && (cfg.tierWeights[e.tier] ?? 0) > 0)
  const evById = new Map(events.map((e) => [e.id, e]))
  const weighted: WeightedEntry[] = []
  for (const entry of Object.values(store.entries)) {
    const event = evById.get(entry.eventId)
    if (!event || !entry.deck.avatar) continue
    const tierW = cfg.tierWeights[event.tier] ?? 0
    if (tierW <= 0) continue
    const ageDays = Math.max(0, daysBetween(event.date, asOf))
    weighted.push({
      entry, event, arch: classifyDeck(entry.deck, entry.archetypeOverride),
      weight: recencyWeight(ageDays, cfg.halfLifeDays) * tierW * sizeFactor(event.players),
      ageDays,
      points: placementPoints(entry.placement),
      finish: entry.placement && event.players ? Math.log2(Math.max(1, event.players) / entry.placement) : null,
    })
  }

  // ---- matches → per-entry results ----
  const entryArch = new Map(weighted.map((w) => [w.entry.id, w.arch.key]))
  const matchTally = new Map<string, { w: number; n: number }>()
  const tally = (k: string, w: number, n: number) => { const t = matchTally.get(k) ?? { w: 0, n: 0 }; t.w += w; t.n += n; matchTally.set(k, t) }
  let withMatches = 0
  const entriesWithPairings = new Set<string>()
  for (const m of Object.values(store.matches)) {
    if (m.kind !== 'tournament' || !evById.has(m.eventId)) continue
    const a = entryArch.get(m.a), b = entryArch.get(m.b)
    if (!a || !b || a === b) continue
    withMatches++
    entriesWithPairings.add(m.a); entriesWithPairings.add(m.b)
    const sa = m.result === 'A' ? 1 : m.result === 'draw' ? 0.5 : 0
    tally(a, sa, 1); tally(b, 1 - sa, 1)
  }
  // records only where no pairings were entered for that player (no double counting)
  for (const w of weighted) {
    const r = w.entry.record
    if (!r || entriesWithPairings.has(w.entry.id)) continue
    tally(w.arch.key, r.wins + r.draws * 0.5, r.wins + r.losses + r.draws)
  }

  // ---- archetype roll-up ----
  const byArch = new Map<string, WeightedEntry[]>()
  for (const w of weighted) byArch.set(w.arch.key, [...(byArch.get(w.arch.key) ?? []), w])
  const totalW = sum(weighted.map((w) => w.weight)) || 1
  const totalPts = sum(weighted.map((w) => w.weight * w.points)) || 1
  const full = weighted.filter((w) => w.event.fullStandings)
  const totalFull = sum(full.map((w) => w.weight))
  const recentCut = recentCutoff(events.map((e) => e.date), asOf, cfg.recentDays)
  const recent = weighted.filter((w) => w.event.date >= recentCut)
  const earlier = weighted.filter((w) => w.event.date < recentCut)
  const totalRecent = sum(recent.map((w) => w.weight)), totalEarlier = sum(earlier.map((w) => w.weight))
  const finishes = weighted.filter((w) => w.finish !== null).map((w) => w.finish!)
  const finishMean = finishes.length ? sum(finishes) / finishes.length : 0

  // article buzz (recent window): avatar mentions + mentions of the archetype's core cards
  const articleCut = new Date(Date.parse(asOf) - cfg.recentDays * 86400000).toISOString().slice(0, 10)
  const articles = Object.values(store.articles).filter((a) => a.date >= articleCut && a.date <= asOf)
  const avatarMentions = new Map<string, number>()
  for (const a of articles) for (const m of a.mentions) if (m.avatar) avatarMentions.set(m.avatar, (avatarMentions.get(m.avatar) ?? 0) + Math.min(5, m.count))
  const totalMentions = sum([...avatarMentions.values()]) || 1

  const psoA = psoArchetypes()
  const psoAv = psoAvatars()
  const stats: ArchetypeStats[] = []
  for (const [key, ws] of byArch) {
    const a = ws[0].arch
    const wsum = sum(ws.map((w) => w.weight))
    const fsum = sum(ws.filter((w) => w.event.fullStandings).map((w) => w.weight))
    const fin = ws.filter((w) => w.finish !== null)
    const t = matchTally.get(key)
    const rW = sum(ws.filter((w) => w.event.date >= recentCut).map((w) => w.weight))
    const eW = sum(ws.filter((w) => w.event.date < recentCut).map((w) => w.weight))
    const recentShare = totalRecent ? rW / totalRecent : 0
    const earlierShare = totalEarlier ? eW / totalEarlier : 0
    const best = ws.filter((w) => w.entry.placement).sort((x, y) => x.entry.placement! - y.entry.placement! || (y.event.players ?? 0) - (x.event.players ?? 0))[0]
    const pso = a.named ? null : psoA.get(key) ?? null
    stats.push({
      key, name: a.name, avatar: a.avatar, elements: a.elements, named: a.named,
      entries: ws.length,
      events: new Set(ws.map((w) => w.event.id)).size,
      topShare: wsum / totalW,
      pointsShare: sum(ws.map((w) => w.weight * w.points)) / totalPts,
      fieldShare: totalFull > 0 ? fsum / totalFull : null,
      wins: ws.filter((w) => w.entry.placement === 1).length,
      top4: ws.filter((w) => (w.entry.placement ?? 99) <= 4).length,
      top8: ws.filter((w) => (w.entry.placement ?? 99) <= 8).length,
      finishScore: fin.length ? (sum(fin.map((w) => w.finish!)) + finishMean * 3) / (fin.length + 3) : null,
      matchWinRate: t && t.n ? shrinkRate(t.w, t.n, 0.5, 10) : null,
      matchGames: t?.n ?? 0,
      pso,
      momentum: totalRecent && totalEarlier ? recentShare - earlierShare : 0,
      recentShare, earlierShare,
      buzz: (avatarMentions.get(a.avatar) ?? 0) / totalMentions,
      projected: 0,
      strength: 0.5,
      variants: clusterVariants(ws.map((w) => w.entry)),
      lastSeen: ws.map((w) => w.event.date).sort().at(-1)!,
      bestFinish: best ? { placement: best.entry.placement!, event: best.event.name, date: best.event.date } : null,
    })
  }

  // PSO archetypes that never reached a reported top cut still belong in the projected field
  for (const p of psoA.values()) {
    if (stats.some((s) => s.key === p.key) || p.games < 500) continue
    stats.push({
      key: p.key, name: defaultName(p.avatar, p.elements), avatar: p.avatar, elements: p.elements as Element[], named: false,
      entries: 0, events: 0, topShare: 0, pointsShare: 0, fieldShare: totalFull ? 0 : null, wins: 0, top4: 0, top8: 0,
      finishScore: null, matchWinRate: null, matchGames: 0, pso: p, momentum: 0, recentShare: 0, earlierShare: 0,
      buzz: 0, projected: 0, strength: 0.5, variants: [], lastSeen: '', bestFinish: null,
    })
  }

  // ---- strength (vs an average field) ----
  for (const s of stats) {
    // PSO online win rates run hot and cold with pilot skill and deck age: trust half of the gap from 50%
    const psoWr = s.pso?.winRate != null ? 0.5 + ((s.pso.winRate / 100) - 0.5) * 0.5 : null
    const finishAdj = s.finishScore !== null ? 0.5 + Math.max(-0.08, Math.min(0.08, (s.finishScore - finishMean) * 0.06)) : null
    const prior = psoWr ?? finishAdj ?? 0.5
    const t = matchTally.get(s.key)
    s.strength = t && t.n ? shrinkRate(t.w, t.n, prior, 20) : finishAdj !== null && psoWr !== null ? (psoWr + finishAdj) / 2 : prior
  }

  // ---- projected field share ----
  const P = cfg.projection
  const psoTotal = sum(stats.map((s) => s.pso?.share ?? 0)) || 1
  const hasFull = totalFull > 0
  for (const s of stats) {
    const top = 0.6 * s.topShare + 0.4 * s.pointsShare
    const field = hasFull ? s.fieldShare ?? 0 : top
    const pso = (s.pso?.share ?? 0) / psoTotal
    const base = (P.topCut * top + P.fullField * field + P.pso * pso) / (P.topCut + P.fullField + P.pso)
    // momentum tilts toward what's rising (capped so one hot weekend can't double a deck)
    const tilt = 1 + Math.max(-0.5, Math.min(0.6, P.momentum * (s.momentum / Math.max(0.02, s.earlierShare || s.recentShare || 0.02))))
    s.projected = base * tilt * (1 + P.buzz * Math.min(1, s.buzz * 5))
  }
  const projTotal = sum(stats.map((s) => s.projected)) || 1
  for (const s of stats) s.projected /= projTotal
  stats.sort((a, b) => b.projected - a.projected)

  const byTier: Record<string, number> = {}
  for (const e of events) byTier[e.tier] = (byTier[e.tier] ?? 0) + 1
  return {
    asOf, config: cfg, window: { from, to: asOf }, recentFrom: recentCut, events, weighted, archetypes: stats,
    totals: { events: events.length, decks: weighted.length, players: sum(events.map((e) => e.players ?? 0)), byTier, withMatches, articles: articles.length },
  }
}
