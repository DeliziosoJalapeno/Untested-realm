// "Win this turn" solver. An exhaustive minimax over the solver's own turn, built on the engine's
// legal-move generator: the solver's decisions are OR nodes (one winning move is enough), every
// answer the defender gets during that turn (defend, intercept, choices from its own cards) is an
// AND node (the line must win against all of them). Ending the turn is a loss.
//
// Used three ways: the puzzle test proves each puzzle is solvable and that its published line wins
// against the best defence; the live puzzle plays the defender with it (the defender picks an answer
// that refutes the attack whenever one exists); and puzzle authoring counts the winning first moves.
import { applyAction, cloneState, expandActions, getScript, type Action, type GameState, type PlayerId } from '@sorcery/shared'

export interface SolveResult {
  /** a forced win exists from this position */
  win: boolean
  /** positions examined */
  nodes: number
  /** the search hit its node budget before finishing: `win: false` is then "not proven" */
  capped: boolean
}

/** Bookkeeping in `flow` that never decides what can still happen: the animation trail, the last-attack
 *  callout the board draws, and two lookup caches stamped with the id counter. */
const COSMETIC_FLOW = ['moveAnim', 'moveSeq', 'lastAttack', 'disablerIndex', 'staticGrantIndex']

/** A position key: everything that decides what can still happen this turn, and nothing else. Two orders
 *  of the same independent moves must give the same key, or the search revisits every position once per
 *  order (a rich puzzle then costs hundreds of thousands of positions where thousands would do). So the
 *  key leaves out the log, the clocks and the cosmetic bookkeeping above; names every unit, artifact,
 *  aura, site and prompt by its card (or its place in the queue) where the raw id depends on how many ids
 *  were minted before it; and reads each cemetery as a set (no card cares in what order cards died). */
export function positionKey(s: GameState): string {
  const { log, seed, nextId, clock, flow, players, ...rest } = s as any
  void log; void seed; void nextId; void clock
  const f: Record<string, unknown> = { ...(flow ?? {}) }
  for (const k of COSMETIC_FLOW) delete f[k]
  // where a unit last stepped from matters only to an attack it has yet to make (Dread Thicket)
  const from = f.lastStepFrom as { unitId: string } | undefined
  if (from && s.units[from.unitId]?.tapped !== false) delete f.lastStepFrom
  const ps = (players as any[]).map((p) => ({ ...p, cemetery: Array.isArray(p.cemetery) ? [...p.cemetery].sort() : p.cemetery }))
  const canon = new Map<string, string>()
  for (const u of Object.values(s.units)) if (u.cardId) canon.set(u.id, `U:${u.cardId}`)
  for (const a of Object.values(s.artifacts)) if (a.cardId) canon.set(a.id, `A:${a.cardId}`)
  for (const r of Object.values(s.auras)) if ((r as any).cardId) canon.set(r.id, `R:${(r as any).cardId}`)
  for (const x of Object.values(s.sites)) if (x.cardId) canon.set(x.id, `S:${x.cardId}`)
  s.prompts.forEach((p, i) => canon.set(p.id, `P:${i}`))
  const raw = JSON.stringify({ ...rest, players: ps, flow: f })
  const text = raw.replace(/"([a-z]+\d+)"/g, (m, id) => { const c = canon.get(id); return c ? `"${c}"` : m })
  // two independent 53-bit hashes of the position: the full text of every position would not fit in
  // memory on a deep puzzle, and a 106-bit collision is not a practical concern
  return `${cyrb53(text, 1)}.${cyrb53(text, 0x9e3779b9)}`
}

function cyrb53(str: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/** every line counts in a puzzle: minion Spellcasters may cast, and targeted abilities are tried */
const GEN = { minionCasters: true, abilityTargets: true }

type Kid = { action: Action; next: GameState }

/** Every answer the defender has. The engine's move generator was written for the computer player and
 *  offers, at a "who defends?" question, no one and each unit alone. A puzzle must win
 *  against every defence, so every group of two or more is added here: two guards defending
 *  together is a different answer from either alone (and the only one a Lord of Fear allows). */
export function defenderAnswers(s: GameState, mover: PlayerId): Kid[] {
  const kids: Kid[] = expandActions(s, mover, GEN)
  const p = s.prompts[0]
  if (!p || (p.kind !== 'defend' && p.kind !== 'intercept')) return kids
  const cands: string[] = Array.isArray((p.data as any)?.candidates) ? (p.data as any).candidates : []
  if (cands.length < 2 || cands.length > 8) return kids
  const sig = (ids: unknown): string => JSON.stringify(Array.isArray(ids) ? [...ids].sort() : ids)
  const seen = new Set(kids.map((k) => sig((k.action as any).choice)))
  for (let mask = 1; mask < 1 << cands.length; mask++) {
    const pick = cands.filter((_, i) => mask & (1 << i))
    if (pick.length < 2 || seen.has(sig(pick))) continue
    const next = cloneState(s)
    const action: Action = { t: 'prompt', promptId: p.id, choice: pick }
    if (applyAction(next, mover, action).ok) kids.push({ action, next })
  }
  return kids
}

export class Solver {
  nodes = 0
  capped = false
  private memo = new Map<string, boolean>()
  constructor(private me: PlayerId, private budget = 60000) {}

  /** is `s` a forced win for the solver before its turn ends? */
  wins(s: GameState): boolean {
    if (s.winner === this.me) return true
    if (s.winner !== null || s.phase === 'over') return false
    const k = positionKey(s)
    const hit = this.memo.get(k)
    if (hit !== undefined) return hit // an answer already proven stays known after the budget runs out
    if (this.nodes >= this.budget) { this.capped = true; return false }
    this.nodes++
    const prompt = s.prompts[0]
    const mover: PlayerId | null = prompt ? prompt.player : s.phase === 'main' && s.activePlayer === this.me ? this.me : null
    let result = false
    if (mover !== null) {
      if (mover === this.me) result = this.ordered(expandActions(s, mover, GEN).filter((e) => this.useful(s, e.action))).some((e) => this.wins(e.next))
      else { const kids = defenderAnswers(s, mover); result = kids.length > 0 && kids.every((e) => this.wins(e.next)) }
    }
    this.memo.set(k, result)
    return result
  }

  /** moves that can't be part of a win this turn are left out of the solver's own choices: passing,
   *  drawing a site, and — when the defender is already at Death's Door — attacking a site (life loss
   *  can never be the death blow). An attack that sets something off stays in: a Captain Baldassare
   *  attacking a site still plunders, and that can be the whole point. */
  private useful(s: GameState, a: Action): boolean {
    if (a.t === 'endTurn' || a.t === 'concede') return false
    if (a.t === 'avatarSite' && a.mode === 'draw') return false
    if (a.t === 'moveAttack' && a.attack && 'site' in a.attack) {
      const foe = s.units[s.players[this.me === 0 ? 1 : 0].avatarUnitId]
      if (foe?.deathsDoor && !this.attackSetsSomethingOff(s, a.unitId)) return false
    }
    return true
  }

  /** does this unit's attack do more than strike: a trigger of its own, or of an ally watching it? */
  private attackSetsSomethingOff(s: GameState, unitId: string): boolean {
    const u = s.units[unitId]
    if (!u) return false
    const own = getScript(u.name)
    if (own?.afterAttack || own?.siteStrikeChoice) return true
    return Object.values(s.units).some((v) => v.id !== u.id && v.controller === u.controller && !!getScript(v.name)?.afterAllyAttack)
  }

  /** try the forcing moves first: attacks on the Avatar, then other attacks and spells, plain moves last */
  private ordered<T extends { action: Action; next: GameState }>(kids: T[]): T[] {
    const rank = (e: T): number => {
      if (e.next.winner === this.me) return 0
      const a = e.action
      if (a.t === 'prompt') return 1
      if (a.t === 'moveAttack') return a.attack ? 2 : 5
      if (a.t === 'castSpell' || a.t === 'activate') return 3
      return 4
    }
    return [...kids].sort((x, y) => rank(x) - rank(y))
  }

  /** the solver's moves from `s` that keep a forced win */
  winningMoves(s: GameState): Action[] {
    const mover = s.prompts[0] ? s.prompts[0].player : this.me
    if (mover !== this.me) return []
    return expandActions(s, this.me, GEN)
      .filter((e) => this.useful(s, e.action) && this.wins(e.next))
      .map((e) => e.action)
  }

  /** the defender's best answer to the open question: one after which the attack no longer wins by
   *  force, if there is one; otherwise null (every answer loses) */
  refutation(s: GameState): Action | null {
    const prompt = s.prompts[0]
    if (!prompt || prompt.player === this.me) return null
    for (const e of defenderAnswers(s, prompt.player)) if (!this.wins(e.next)) return e.action
    return null
  }
}

export function solve(s: GameState, me: PlayerId, budget = 60000): SolveResult {
  const solver = new Solver(me, budget)
  const win = solver.wins(s)
  return { win, nodes: solver.nodes, capped: solver.capped }
}
