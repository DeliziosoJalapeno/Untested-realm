// Card-level view of the field: how many weighted decks run each card, how many copies, which
// archetypes run it, and whether that is rising. "Rising" cards are what the field will bring that it
// didn't bring last month — the tech to expect, or to beat to the punch.
import { findCard } from '../../../shared/src/cards/db'
import { psoCard } from '../sources/pso'
import { cardRoles, type Role } from '../cards'
import type { MetaSnapshot, WeightedEntry } from './meta'
import { sum } from '../util/stats'

export interface CardTrend {
  card: string
  type: string
  /** weighted share of decks with at least one copy */
  adoption: number
  recent: number
  earlier: number
  delta: number
  avgCopies: number
  decks: number
  /** archetypes running it, most lists first */
  archetypes: { name: string; rate: number; lists: number }[]
  roles: Role[]
  psoImpact: number | null
  psoGames: number | null
}

export function cardTrends(snap: MetaSnapshot): CardTrend[] {
  const recentCut = snap.recentFrom
  const W = sum(snap.weighted.map((w) => w.weight)) || 1
  const rec = snap.weighted.filter((w) => w.event.date >= recentCut)
  const ear = snap.weighted.filter((w) => w.event.date < recentCut)
  const RW = sum(rec.map((w) => w.weight)), EW = sum(ear.map((w) => w.weight))
  const by = new Map<string, WeightedEntry[]>()
  for (const w of snap.weighted) for (const card of new Set([...Object.keys(w.entry.deck.spellbook), ...Object.keys(w.entry.deck.atlas)])) by.set(card, [...(by.get(card) ?? []), w])
  const archCount = new Map<string, number>()
  for (const w of snap.weighted) archCount.set(w.arch.key, (archCount.get(w.arch.key) ?? 0) + 1)
  const out: CardTrend[] = []
  for (const [card, ws] of by) {
    const adoption = sum(ws.map((w) => w.weight)) / W
    const recent = RW ? sum(ws.filter((w) => w.event.date >= recentCut).map((w) => w.weight)) / RW : 0
    const earlier = EW ? sum(ws.filter((w) => w.event.date < recentCut).map((w) => w.weight)) / EW : 0
    const copies = ws.map((w) => (w.entry.deck.spellbook[card] ?? 0) + (w.entry.deck.atlas[card] ?? 0))
    const perArch = new Map<string, { name: string; n: number }>()
    for (const w of ws) { const x = perArch.get(w.arch.key) ?? { name: w.arch.name, n: 0 }; x.n++; perArch.set(w.arch.key, x) }
    const pso = psoCard(card)
    out.push({
      card, type: findCard(card)?.type ?? '?', adoption, recent, earlier, delta: RW && EW ? recent - earlier : 0,
      avgCopies: sum(copies) / copies.length, decks: ws.length,
      archetypes: [...perArch.entries()].map(([k, v]) => ({ name: v.name, rate: v.n / (archCount.get(k) ?? 1), lists: v.n })).sort((a, b) => b.lists - a.lists || b.rate - a.rate).slice(0, 4),
      roles: [...cardRoles(card)], psoImpact: pso?.impact ?? null, psoGames: pso?.n ?? null,
    })
  }
  return out.sort((a, b) => b.adoption - a.adoption)
}

/** Core cards (in ≥ 75% of an archetype's lists) and flex slots (25–75%). */
export function archetypeCards(snap: MetaSnapshot, key: string) {
  const ws = snap.weighted.filter((w) => w.arch.key === key)
  const n = ws.length
  if (!n) return { core: [], flex: [] }
  const count = new Map<string, { lists: number; copies: number }>()
  for (const w of ws) for (const [c, k] of [...Object.entries(w.entry.deck.spellbook), ...Object.entries(w.entry.deck.atlas)]) {
    const x = count.get(c) ?? { lists: 0, copies: 0 }; x.lists++; x.copies += k; count.set(c, x)
  }
  const rows = [...count].map(([card, x]) => ({ card, rate: x.lists / n, avg: x.copies / x.lists })).sort((a, b) => b.rate - a.rate || b.avg - a.avg)
  return { core: rows.filter((r) => r.rate >= 0.75), flex: rows.filter((r) => r.rate >= 0.25 && r.rate < 0.75) }
}
