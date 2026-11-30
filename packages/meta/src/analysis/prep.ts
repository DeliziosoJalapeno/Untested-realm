// Turning the analysis into a preparation plan.
// For each deck the team is considering (config/team.json "candidates", or the best-EV archetypes when
// none are listed): its expected win rate against the projected field, how confident that number is,
// where it's exposed, and how to split the testing hours. Testing time goes where it changes the
// decision most: share of the field × how uncertain the matchup is.
import { classifyDeck } from './archetypes'
import { deckExposure, bestCardsForRoles, type AxisReport } from './holes'
import type { MatchupMatrix } from './matchups'
import type { ArchetypeStats } from './meta'
import type { CardTrend } from './cardTrends'
import type { DeckList } from '../types'

export interface PrepCandidate {
  name: string
  archetype: string
  archetypeKey: string
  ev: number
  /** fraction of the projected field where the matchup estimate rests on 3+ weighted games */
  evidence: number
  testing: { opponent: string; share: number; p: number; n: number; real: number; hours: number; why: string }[]
  exposure: { label: string; fieldThreat: number; answers: number; prepared: number }[]
  suggestions: { label: string; cards: { name: string; note: string }[] }[]
  deck?: DeckList
}

export function prepCandidate(
  name: string,
  archKey: string,
  archName: string,
  archetypes: ArchetypeStats[],
  M: MatchupMatrix,
  axes: AxisReport[],
  trends: CardTrend[],
  hours: number,
  deck?: DeckList,
): PrepCandidate {
  const row = M.get(archKey)
  const field = archetypes.filter((a) => a.projected >= 0.01)
  const total = field.reduce((s, a) => s + a.projected, 0) || 1
  let ev = 0, evid = 0
  const pri: { a: ArchetypeStats; p: number; n: number; real: number; score: number }[] = []
  for (const a of field) {
    const c = row?.get(a.key) ?? { p: 0.5, n: 0, real: 0 }
    ev += (a.projected / total) * c.p
    if (c.real >= 3 && a.key !== archKey) evid += a.projected / total
    // value of information: share × sd of the posterior (Beta with prior strength 6)
    const sd = Math.sqrt((c.p * (1 - c.p)) / (c.n + 6 + 1))
    pri.push({ a, p: c.p, n: c.n, real: c.real, score: (a.projected / total) * sd * (a.key === archKey ? 0.6 : 1) })
  }
  const scoreTotal = pri.reduce((s, x) => s + x.score, 0) || 1
  const testing = pri
    .sort((x, y) => y.score - x.score)
    .slice(0, 8)
    .map((x) => ({
      opponent: x.a.name, share: x.a.projected, p: x.p, n: x.n, real: x.real,
      hours: Math.round((x.score / scoreTotal) * hours * 2) / 2,
      why: x.real < 3 ? (x.n >= 3 ? 'self-play only: confirm with real games' : 'no real data yet') : x.p < 0.45 ? 'unfavoured: find the line or the tech' : x.p > 0.58 ? 'confirm the edge holds' : 'coin-flip: sideboard plan decides it',
    }))
    .filter((t) => t.hours > 0)
  const exp = deck ? deckExposure(deck, axes) : []
  const suggestions = deck
    ? exp.filter((e) => e.risk >= 0.25).slice(0, 3).map((e) => ({
        label: `${e.label}: ${e.answers} answer${e.answers === 1 ? '' : 's'} (want ${e.prepared}+), ${Math.round(e.fieldThreat * 100)}% of the field presents it`,
        cards: bestCardsForRoles(axes.find((a) => a.threat === e.threat)!.answers, trends, classifyDeck(deck).elements, 5),
      }))
    : []
  return {
    name, archetype: archName, archetypeKey: archKey, ev, evidence: evid, testing,
    exposure: exp.map(({ label, fieldThreat, answers, prepared }) => ({ label, fieldThreat, answers, prepared })),
    suggestions, deck,
  }
}
