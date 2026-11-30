// Matchups and expected value against the projected field.
// Evidence comes from three places, weighted by how much each is worth (config.matchWeights):
//   tournament pairings (entered by hand or from a source that publishes rounds) — the real thing;
//   the team's testing logs — real games, but practice games;
//   engine self-play (`meta sim`) — many games, but bots don't play like people.
// Every cell is shrunk toward the log5 estimate from the two archetypes' overall strengths, so a cell
// with no games shows a reasonable guess and a cell with 3 games doesn't swing to 100%.
import type { MetaConfig } from '../config'
import type { MetaStore } from '../types'
import { log5 } from '../util/stats'
import type { ArchetypeStats, MetaSnapshot } from './meta'

/** p: estimate; n: weighted games behind it; real: weighted tournament/testing games (no self-play) */
export interface MatchupCell { p: number; n: number; real: number; observed: number | null; prior: number }
export type MatchupMatrix = Map<string, Map<string, MatchupCell>>

const PRIOR_GAMES = 6

export interface Evidence { w: number; n: number; real: number }

/** Raw weighted results between archetypes, from every stored match whose two entries we can classify. */
export function matchupEvidence(store: MetaStore, snap: MetaSnapshot, cfg: MetaConfig, extraEntryArch?: Map<string, string>) {
  const arch = new Map(snap.weighted.map((w) => [w.entry.id, w.arch.key]))
  for (const [k, v] of extraEntryArch ?? []) arch.set(k, v)
  const ev = new Map<string, Evidence>()
  const add = (a: string, b: string, s: number, wt: number, real: boolean) => {
    const k = `${a}→${b}`
    const t = ev.get(k) ?? { w: 0, n: 0, real: 0 }
    t.w += s * wt; t.n += wt
    if (real) t.real += wt
    ev.set(k, t)
  }
  for (const m of Object.values(store.matches)) {
    const a = arch.get(m.a), b = arch.get(m.b)
    if (!a || !b || a === b) continue
    const wt = cfg.matchWeights[m.kind] ?? 0
    if (!wt) continue
    if (m.kind === 'sim' && m.games) {
      // self-play stores a pairing's game score; each game is its own observation
      const g = m.games, total = g.a + g.b + (g.draws ?? 0)
      if (!total) continue
      const sa = (g.a + 0.5 * (g.draws ?? 0)) / total
      add(a, b, sa, wt * total, false); add(b, a, 1 - sa, wt * total, false)
      continue
    }
    // a tournament or testing match counts once, whatever its game score
    const sa = m.result === 'A' ? 1 : m.result === 'draw' ? 0.5 : 0
    add(a, b, sa, wt, true); add(b, a, 1 - sa, wt, true)
  }
  return ev
}

export function buildMatrix(archetypes: ArchetypeStats[], evidence: Map<string, Evidence>): MatchupMatrix {
  const M: MatchupMatrix = new Map()
  for (const a of archetypes) {
    const row = new Map<string, MatchupCell>()
    for (const b of archetypes) {
      if (a.key === b.key) { row.set(b.key, { p: 0.5, n: 0, real: 0, observed: null, prior: 0.5 }); continue }
      const prior = log5(a.strength, b.strength)
      const e = evidence.get(`${a.key}→${b.key}`)
      const n = e?.n ?? 0
      row.set(b.key, { p: (prior * PRIOR_GAMES + (e?.w ?? 0)) / (PRIOR_GAMES + n), n, real: e?.real ?? 0, observed: n ? e!.w / n : null, prior })
    }
    M.set(a.key, row)
  }
  return M
}

export interface FieldEV {
  key: string
  name: string
  /** expected match win rate against the projected field */
  ev: number
  /** share of the projected field covered by matchups with at least 3 weighted REAL games (self-play excluded) */
  evidence: number
  best: { key: string; name: string; p: number; share: number }[]
  worst: { key: string; name: string; p: number; share: number }[]
}

export function fieldEV(archetypes: ArchetypeStats[], M: MatchupMatrix, candidates = archetypes): FieldEV[] {
  const byKey = new Map(archetypes.map((a) => [a.key, a]))
  const covered = archetypes.reduce((s, a) => s + a.projected, 0) || 1
  return candidates.map((c) => {
    const row = M.get(c.key)!
    let ev = 0, evid = 0
    const cells = archetypes.map((o) => {
      const cell = row.get(o.key)!
      ev += (o.projected / covered) * cell.p
      if (cell.real >= 3 && o.key !== c.key) evid += o.projected / covered
      return { key: o.key, name: byKey.get(o.key)!.name, p: cell.p, share: o.projected }
    })
    const relevant = cells.filter((x) => x.key !== c.key && x.share >= 0.02)
    return {
      key: c.key, name: c.name, ev, evidence: evid,
      best: [...relevant].sort((a, b) => b.p - a.p).slice(0, 3),
      worst: [...relevant].sort((a, b) => a.p - b.p).slice(0, 3),
    }
  }).sort((a, b) => b.ev - a.ev)
}
