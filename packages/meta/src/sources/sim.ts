// Engine self-play matchups. The game engine in this repo plays every Alpha/Beta card, and its bots can
// play any two decklists against each other, so for matchups nobody has logged yet we can at least see
// what the engine thinks. Bots don't play like pros (they misjudge races, they don't bluff), so these
// games are weighted low (config.matchWeights.sim), never count as "evidence", and the dashboard marks
// cells that rest on them.
//
// Each archetype is represented by its best recent finisher's list. Seats and who-goes-first alternate.
// Pairings can be split across processes (`part`), which the CLI uses to run one job per core.
import { createGame, applyAction, validateDeck, type PlayerId, type DeckList } from '../../../shared/src'
import '../../../shared/src/cards/scripts/index'
import { botAction, botNeedsToAct } from '../../../client/src/bot'
import type { MetaConfig } from '../config'
import type { MetaEvent, MetaMatch, MetaStore } from '../types'
import { buildSnapshot } from '../analysis/meta'

export interface SimOptions {
  top: number
  games: number
  seed: number
  log: (m: string) => void
  maxMsPerGame?: number
  /** play only pairings i, i+n, i+2n… of the full list */
  part?: { i: number; n: number }
  onMatch?: (m: MetaMatch) => void
}

function playOne(a: DeckList, b: DeckList, seed: number, first: PlayerId, maxMs: number): 0 | 1 | null {
  const g = createGame([a, b], ['A', 'B'], seed, first)
  let n = 0
  const t0 = Date.now()
  while (g.winner === null && g.phase !== 'over' && n++ < 6000 && g.turn <= 70 && Date.now() - t0 < maxMs) {
    const s = ([0, 1] as PlayerId[]).find((x) => botNeedsToAct(g, x))
    if (s === undefined) break
    let act = botAction(g, s)
    if (!applyAction(g, s, act).ok) { act = botAction(g, s); if (!applyAction(g, s, act).ok) break }
  }
  return g.winner === null ? null : (g.winner as 0 | 1)
}

export function simEvent(day: string): MetaEvent {
  return { id: `sim:${day}`, source: 'sim', name: `Engine self-play ${day}`, date: day, tier: 'testing', format: 'constructed' }
}

export function simPairings(store: MetaStore, cfg: MetaConfig, asOf: string, top: number) {
  const snap = buildSnapshot(store, cfg, asOf)
  const reps: { key: string; name: string; entryId: string; deck: DeckList }[] = []
  for (const a of snap.archetypes.filter((x) => x.entries > 0)) {
    const best = snap.weighted
      .filter((w) => w.arch.key === a.key && !validateDeck(w.entry.deck).some((p) => p.level === 'error'))
      .sort((x, y) => (x.entry.placement ?? 99) - (y.entry.placement ?? 99) || y.event.date.localeCompare(x.event.date))[0]
    if (best) reps.push({ key: a.key, name: a.name, entryId: best.entry.id, deck: best.entry.deck })
    if (reps.length >= top) break
  }
  const pairs: [typeof reps[0], typeof reps[0]][] = []
  for (let i = 0; i < reps.length; i++) for (let j = i + 1; j < reps.length; j++) pairs.push([reps[i], reps[j]])
  return pairs
}

/** Play the pairings; returns the matches (one per pairing, carrying the game score). */
export function runSim(store: MetaStore, cfg: MetaConfig, asOf: string, opts: SimOptions): MetaMatch[] {
  const ev = simEvent(asOf)
  const pairs = simPairings(store, cfg, asOf, opts.top)
  const out: MetaMatch[] = []
  const { i: pi, n: pn } = opts.part ?? { i: 0, n: 1 }
  for (const [k, [A, B]] of pairs.entries()) {
    if (k % pn !== pi) continue
    // per-pairing seed: results don't depend on how the work was split
    let rng = ((opts.seed * 2654435761) ^ (k * 40503)) >>> 0
    const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng }
    let wa = 0, wb = 0, d = 0
    for (let g = 0; g < opts.games; g++) {
      const swap = g % 2 === 1
      const first = (Math.floor(g / 2) % 2) as PlayerId
      const w = playOne(swap ? B.deck : A.deck, swap ? A.deck : B.deck, rand() % 1e9, first, opts.maxMsPerGame ?? 45000)
      if (w === null) d++
      else if ((w === 0) !== swap) wa++
      else wb++
    }
    const id = `${ev.id}~${A.key}~${B.key}~s${opts.seed}`
    const m: MetaMatch = { id, eventId: ev.id, a: A.entryId, b: B.entryId, result: wa > wb ? 'A' : wb > wa ? 'B' : 'draw', kind: 'sim', games: { a: wa, b: wb, draws: d } }
    out.push(m)
    opts.onMatch?.(m)
    opts.log(`  ${A.name} ${wa}-${wb}${d ? `-${d}` : ''} ${B.name}`)
  }
  return out
}
