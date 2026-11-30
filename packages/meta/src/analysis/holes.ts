// Holes in the metagame: where the field is exposed, and what is being left on the table.
//
//  soft-axis        The field BRINGS a threat but few decks carry answers to it → threat decks will
//                   overperform; whoever packs the answers gets free wins.
//  open-lane        Hardly anyone presents a threat AND hardly anyone can answer it → an attack plan
//                   the field isn't built for.
//  sleeper-arch     Strong in tens of thousands of online games (PSO) but near-absent at tournaments.
//  overperformer    Converts top cuts into wins far above its share (placement points vs presence).
//  hype-trap        Everywhere in top cuts, but converting poorly and middling online.
//  counter-pick     A deck that beats the top of the projected field and that few people are on.
//  sleeper-card     High drawn-vs-not-drawn impact on PSO, low tournament adoption.
//  rising-tech      Adoption jumping in the last month: expect to face it.
import { findCard } from '../../../shared/src/cards/db'
import { allCards } from '../../../shared/src/cards/db'
import { AXES, cardRoles, deckRoleCounts, type AnswerRole, type Element, type ThreatRole } from '../cards'
import { psoCard } from '../sources/pso'
import type { DeckList } from '../types'
import { pct, round, sum } from '../util/stats'
import type { CardTrend } from './cardTrends'
import type { MatchupMatrix } from './matchups'
import type { ArchetypeStats, MetaSnapshot } from './meta'

export type HoleKind = 'soft-axis' | 'open-lane' | 'sleeper-archetype' | 'overperformer' | 'hype-trap' | 'counter-pick' | 'sleeper-card' | 'rising-tech'

export interface Hole {
  kind: HoleKind
  /** 0–1, for ranking within the report */
  severity: number
  title: string
  detail: string
  evidence: string[]
  cards?: { name: string; note: string }[]
  archetypes?: string[]
}

/** How many answer copies count as "prepared" for each axis. */
const PREPARED: Record<ThreatRole, number> = { artifact: 2, aura: 2, airborne: 6, evasive: 3, swarm: 3, big: 3, graveyard: 1, burn: 3 }

/** "fewer than 3 answers", or "no answers" where one is enough */
const short = (t: ThreatRole) => (PREPARED[t] <= 1 ? 'no answers' : `fewer than ${PREPARED[t]} answers`)

export interface AxisReport {
  threat: ThreatRole
  label: string
  answers: AnswerRole[]
  /** projected share of the field presenting this threat */
  threatShare: number
  /** projected-share-weighted mean answer copies per deck */
  answersPerDeck: number
  /** projected share of the field with fewer answers than PREPARED */
  unprepared: number
  /** archetypes presenting the threat most */
  presenters: { name: string; rate: number; share: number }[]
}

function answerCount(deck: DeckList, answers: AnswerRole[]): number {
  let n = 0
  for (const [name, k] of [...Object.entries(deck.spellbook), ...Object.entries(deck.atlas)]) {
    const r = cardRoles(name)
    if (answers.some((a) => r.has(a))) n += k
  }
  return n
}

export function axisReport(snap: MetaSnapshot): AxisReport[] {
  const observed = snap.archetypes.filter((a) => a.entries > 0)
  const shareTotal = sum(observed.map((a) => a.projected)) || 1
  const byArch = new Map<string, typeof snap.weighted>()
  for (const w of snap.weighted) byArch.set(w.arch.key, [...(byArch.get(w.arch.key) ?? []), w])
  return AXES.map((ax) => {
    let threatShare = 0, answers = 0, unprepared = 0
    const presenters: AxisReport['presenters'] = []
    for (const a of observed) {
      const ws = byArch.get(a.key) ?? []
      const W = sum(ws.map((w) => w.weight)) || 1
      const s = a.projected / shareTotal
      let tr = 0, an = 0, un = 0
      for (const w of ws) {
        const roles = deckRoleCounts(w.entry.deck)
        if ((roles[ax.threat] ?? 0) >= ax.threshold) tr += w.weight
        const c = answerCount(w.entry.deck, ax.answers)
        an += w.weight * c
        if (c < PREPARED[ax.threat]) un += w.weight
      }
      threatShare += s * (tr / W); answers += s * (an / W); unprepared += s * (un / W)
      if (tr / W >= 0.5) presenters.push({ name: a.name, rate: tr / W, share: a.projected })
    }
    presenters.sort((x, y) => y.share * y.rate - x.share * x.rate)
    return { threat: ax.threat, label: ax.label, answers: ax.answers, threatShare, answersPerDeck: answers, unprepared, presenters: presenters.slice(0, 5) }
  })
}

/** Best cards in the pool carrying any of these roles, ranked by PSO impact (cards with too few PSO games
 *  rank by adoption instead). Restricted to the given elements when supplied. */
export function bestCardsForRoles(roles: string[], trends: CardTrend[], elements?: Element[], limit = 6): { name: string; note: string }[] {
  const adoption = new Map(trends.map((t) => [t.card, t.adoption]))
  const fits = (name: string) => {
    if (!elements) return true
    const d = findCard(name)
    if (!d) return false
    return (Object.entries(d.thresholds ?? {}) as [Element, number][]).every(([e, n]) => !n || elements.includes(e))
  }
  return allCards
    .filter((c) => c.type !== 'Avatar' && !c.token && roles.some((r) => cardRoles(c.name).has(r as never)) && fits(c.name))
    .map((c) => {
      const p = psoCard(c.name)
      const score = (p && p.n >= 400 ? p.impact : 0) + 10 * (adoption.get(c.name) ?? 0)
      const note = [p && p.n >= 400 ? `PSO impact ${p.impact > 0 ? '+' : ''}${p.impact}` : null, adoption.has(c.name) ? `in ${pct(adoption.get(c.name)!)}% of lists` : 'unplayed in tournaments'].filter(Boolean).join(', ')
      return { name: c.name, note, score }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ name, note }) => ({ name, note }))
}

export function findHoles(snap: MetaSnapshot, axes: AxisReport[], trends: CardTrend[], M: MatchupMatrix): Hole[] {
  const holes: Hole[] = []
  const A = snap.archetypes
  const name = new Map(A.map((a) => [a.key, a.name]))

  // ---- threat/answer axes ----
  for (const ax of axes) {
    const exposed = ax.threatShare * ax.unprepared
    if (ax.threatShare >= 0.2 && ax.unprepared >= 0.45) {
      holes.push({
        kind: 'soft-axis', severity: Math.min(1, exposed * 2.6),
        title: `The field is soft to ${ax.label.toLowerCase()}`,
        detail: `${pct(ax.threatShare)}% of the projected field presents ${ax.label.toLowerCase()}, but ${pct(ax.unprepared)}% of it carries ${short(ax.threat)} (${round(ax.answersPerDeck)} per deck on average). Decks built around this threat should overperform; any deck that packs the answers picks up free percentage points.`,
        evidence: ax.presenters.map((p) => `${p.name}: ${pct(p.rate)}% of lists present it (${pct(p.share)}% of field)`),
        cards: bestCardsForRoles(ax.answers, trends),
        archetypes: ax.presenters.map((p) => p.name),
      })
    } else if (ax.threatShare < 0.2 && ax.unprepared >= 0.6) {
      holes.push({
        kind: 'open-lane', severity: Math.min(1, (1 - ax.threatShare) * ax.unprepared * 0.8),
        title: `Open lane: ${ax.label.toLowerCase()}`,
        detail: `Only ${pct(ax.threatShare)}% of the projected field leans on ${ax.label.toLowerCase()}, and ${pct(ax.unprepared)}% of the field has ${short(ax.threat)} to it. A plan built on it attacks an axis nobody is preparing for.`,
        evidence: [`average answers per deck: ${round(ax.answersPerDeck)}`],
        cards: bestCardsForRoles([ax.threat], trends),
      })
    }
  }

  // ---- archetype-level ----
  const meanTop = sum(A.map((a) => a.topShare)) / Math.max(1, A.filter((a) => a.entries).length)
  for (const a of A) {
    const wr = a.pso?.winRate ?? null
    if (wr !== null && wr >= 54 && (a.pso?.games ?? 0) >= 500 && a.topShare < 0.03) {
      holes.push({
        kind: 'sleeper-archetype', severity: Math.min(1, ((wr - 50) / 15) * (1 - a.topShare / 0.03) * (a.pso!.games / (a.pso!.games + 1000)) * 1.5),
        title: `Sleeper: ${a.name}`,
        detail: `${wr}% win rate over ${a.pso!.games.toLocaleString()} Play Sorcery Online games, yet ${a.entries ? `only ${pct(a.topShare)}% of reported tournament decks (${a.entries} list${a.entries === 1 ? '' : 's'})` : 'no reported tournament lists'}. Either it has a tournament-specific weakness worth finding out, or nobody has brought a tuned list yet.`,
        evidence: [`PSO share ${a.pso!.share}% of online decks`, ...(a.bestFinish ? [`best finish: ${ordinal(a.bestFinish.placement)} at ${a.bestFinish.event}`] : [])],
        archetypes: [a.name],
      })
    }
    if (a.entries >= 4 && a.topShare > 0 && a.pointsShare / a.topShare >= 1.25) {
      holes.push({
        kind: 'overperformer', severity: Math.min(1, (a.pointsShare / a.topShare - 1) * 0.8),
        title: `Overperformer: ${a.name}`,
        detail: `${pct(a.topShare)}% of top-cut decks but ${pct(a.pointsShare)}% of placement points (${a.wins} wins, ${a.top4} top 4s from ${a.entries} lists). It wins the top cuts it reaches.`,
        evidence: a.variants.slice(0, 3).map((v) => `variant "${v.label}": ${v.entries.length} lists`),
        archetypes: [a.name],
      })
    }
    if (a.entries >= 5 && a.topShare >= meanTop * 1.5 && a.pointsShare / a.topShare <= 0.8 && (wr === null || wr < 52)) {
      holes.push({
        kind: 'hype-trap', severity: Math.min(1, (1 - a.pointsShare / a.topShare) * 1.5),
        title: `Hype trap: ${a.name}`,
        detail: `A fixture of top cuts (${pct(a.topShare)}%) that converts poorly (${pct(a.pointsShare)}% of points, ${a.wins} wins)${wr !== null ? ` and wins ${wr}% online` : ''}. Expect to face it; think twice before registering it.`,
        evidence: [],
        archetypes: [a.name],
      })
    }
  }

  // ---- counter-picks against the top of the field ----
  const top = A.filter((a) => a.entries > 0).slice(0, 4)
  for (const x of A) {
    if (x.projected >= 0.06 || top.some((t) => t.key === x.key)) continue
    const row = M.get(x.key)
    if (!row) continue
    const vs = top.map((t) => ({ t, c: row.get(t.key)! })).filter((v) => v.c)
    const strong = vs.filter((v) => v.c.p >= 0.56)
    const evidenced = vs.filter((v) => v.c.n >= 3)
    if (strong.length >= 2 && evidenced.length >= 1) {
      const gain = sum(strong.map((v) => (v.c.p - 0.5) * v.t.projected))
      holes.push({
        kind: 'counter-pick', severity: Math.min(1, gain * 12),
        title: `Counter-pick: ${x.name}`,
        detail: `Favoured against ${strong.map((v) => `${v.t.name} (${pct(v.c.p)}%${v.c.n ? `, ${round(v.c.n)} games` : ', estimate'})`).join(', ')} — and only ${pct(x.projected)}% of the projected field.`,
        evidence: vs.map((v) => `${v.t.name}: ${pct(v.c.p)}% (${v.c.n ? round(v.c.n) + ' weighted games' : 'no games, prior only'})`),
        archetypes: [x.name],
      })
    }
  }

  // ---- cards ----
  const trendBy = new Map(trends.map((t) => [t.card, t]))
  for (const c of allCards) {
    if (c.type === 'Avatar' || c.token) continue
    const p = psoCard(c.name)
    if (!p || p.n < 1000 || p.impact < 3) continue
    const adoption = trendBy.get(c.name)?.adoption ?? 0
    if (adoption >= 0.08) continue
    holes.push({
      kind: 'sleeper-card', severity: Math.min(1, (p.impact / 10) * (1 - adoption / 0.08)),
      title: `Sleeper card: ${c.name}`,
      detail: `Drawing it is worth ${p.impact > 0 ? '+' : ''}${p.impact} points of win rate on PSO (${p.n.toLocaleString()} games, ${p.share}% of PSO decks), but it is in only ${pct(adoption)}% of tournament lists.`,
      evidence: [`elements: ${c.elements.join('/') || 'none'}`, `type: ${c.type}`],
      cards: [{ name: c.name, note: `PSO impact +${p.impact}` }],
    })
  }
  for (const t of trends) {
    if (t.decks < 4 || t.delta < 0.08) continue
    holes.push({
      kind: 'rising-tech', severity: Math.min(1, t.delta * 2.2),
      title: `Rising: ${t.card}`,
      detail: `In ${pct(t.recent)}% of recent lists, up from ${pct(t.earlier)}%. Most of it comes from ${t.archetypes.slice(0, 2).map((a) => a.name).join(' and ')}. Expect to face it and test against it.`,
      evidence: t.archetypes.map((a) => `${a.name}: ${a.lists} list${a.lists === 1 ? '' : 's'} (${pct(a.rate)}% of the archetype)`),
      cards: [{ name: t.card, note: `${round(t.avgCopies)} copies on average` }],
    })
  }
  void name
  // keep the list varied: a dozen rising cards shouldn't bury the one structural weakness
  const CAP: Partial<Record<HoleKind, number>> = { 'rising-tech': 4, 'sleeper-card': 4, 'sleeper-archetype': 4, overperformer: 3, 'hype-trap': 3, 'counter-pick': 4 }
  const seen = new Map<HoleKind, number>()
  return holes.sort((a, b) => b.severity - a.severity).filter((h) => {
    const n = (seen.get(h.kind) ?? 0) + 1
    seen.set(h.kind, n)
    return n <= (CAP[h.kind] ?? 99)
  })
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

/** A specific deck's exposure: per axis, its answers vs how much of the field presents the threat. */
export function deckExposure(deck: DeckList, axes: AxisReport[]) {
  return axes.map((ax) => {
    const answers = answerCount(deck, ax.answers)
    const own = deckRoleCounts(deck)[ax.threat] ?? 0
    const short = answers < PREPARED[ax.threat]
    return { threat: ax.threat, label: ax.label, fieldThreat: ax.threatShare, answers, prepared: PREPARED[ax.threat], ownThreat: own, risk: short ? ax.threatShare : 0 }
  }).sort((a, b) => b.risk - a.risk)
}

export type { ArchetypeStats }
