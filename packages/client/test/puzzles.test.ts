// "Win this turn" puzzles: the published solution of every puzzle must win against EVERY answer the
// engine lets the defender give, and the tempting wrong lines must not.
import { describe, it, expect } from 'vitest'
import { applyAction, cloneState, expandActions, type Action, type GameState } from '@sorcery/shared'
import { PUZZLES } from '../src/puzzle/puzzles'
import { Solver, solve, defenderAnswers } from '../src/puzzle/solver'
import { foeMove, gate, puzzleDefence, playThrough } from '../src/tutorial/runner'
import type { Tut } from '../src/tutorial/scene'

/** follow the puzzle's line from `g`; at each of the defender's decisions, branch over all of them */
function lineWins(line: (t: Tut) => Action | null, g: GameState, ids: Record<string, string>, depth = 0): string | null {
  if (g.winner === 0) return null
  if (g.winner !== null || depth > 40) return 'the game ended without a win'
  const prompt = g.prompts[0]
  if (prompt && prompt.player === 1) {
    const kids = defenderAnswers(g, 1) // every group of defenders, not only one at a time
    if (!kids.length) return `the defender has no legal answer to ${prompt.kind}`
    for (const k of kids) { const why = lineWins(line, k.next, ids, depth + 1); if (why) return `after the defender answers ${JSON.stringify(k.action.t === 'prompt' ? k.action.choice : k.action)}: ${why}` }
    return null
  }
  const a = line({ g, ids })
  if (!a) return 'the line has no move here'
  const next = cloneState(g)
  const r = applyAction(next, 0, a)
  if (!r.ok) return `the engine rejects ${JSON.stringify(a)}: ${r.error}`
  return lineWins(line, next, ids, depth + 1)
}

describe('puzzles', () => {
  it('are ordered easiest first and have hints and a solution', () => {
    expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(PUZZLES.length)
    let last = 1
    for (const p of PUZZLES) {
      expect(p.puzzle!.stars, p.id).toBeGreaterThanOrEqual(last); last = p.puzzle!.stars
      expect(p.puzzle!.hints.length, p.id).toBeGreaterThanOrEqual(2)
      expect(p.puzzle!.solution.length, p.id).toBeGreaterThan(80)
    }
  })

  for (const p of PUZZLES) {
    it(`"${p.title}": the published line wins against every defence`, () => {
      const t = p.build()
      expect(t.g.units[t.ids.foe].deathsDoor, 'the defender starts at Death\'s Door').toBe(true)
      expect(lineWins(p.steps[0].solve!, t.g, t.ids)).toBeNull()
    })
    it(`"${p.title}": can be played through against the live defender`, () => {
      expect(playThrough(p)).toBeNull()
    })
  }

  it('the position is not already won by the obvious attack (the defender holds)', () => {
    // Trapdoor: sending both attackers without springing the trap fails — two guards, two attacks
    const t = PUZZLES.find((p) => p.id === 'puzzle:trapdoor')!.build()
    const attack = (key: string): Action => ({ t: 'moveAttack', unitId: t.ids[key], path: [{ x: 2, y: 3, region: 'surface' }], attack: { unit: t.ids.foe } })
    expect(applyAction(t.g, 0, attack('sol')).ok).toBe(true)
    expect(t.g.prompts[0]?.kind).toBe('defend')
    expect(applyAction(t.g, 1, puzzleDefence(t.g)).ok).toBe(true) // a guard steps in
    expect(t.g.winner).toBeNull()
    expect(solve(t.g, 0).win).toBe(false) // …and from here there is no win left this turn
  })

  it('the solver finds the forced win and the key first move', () => {
    const p = PUZZLES.find((x) => x.id === 'puzzle:sirens-call')!
    const t = p.build()
    const s = new Solver(0)
    expect(s.wins(t.g)).toBe(true)
    const first = s.winningMoves(t.g)
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ t: 'activate', ability: 'beckon', targets: [t.ids.foe] })
  })

  it('ending the turn is refused: the puzzle is to win this turn', () => {
    const p = PUZZLES[0], t = p.build()
    expect(gate(p, 0, { t: 'endTurn' }, t)).toMatch(/win this turn/i)
    expect(gate(p, 0, p.steps[0].solve!(t)!, t)).toBeNull()
  })
})

describe('Redemption, the four-star puzzle', () => {
  const lesson = PUZZLES.find((p) => p.id === 'puzzle:redemption')!
  const GEN = { minionCasters: true, abilityTargets: true }
  /** the first `n` moves of the published line: lift, whom, where, Displace, where, Bane of Aventis */
  const setUp = (t: Tut, n: number) => { for (let i = 0; i < n; i++) expect(applyAction(t.g, 0, lesson.steps[0].solve!(t)!).ok, `move ${i + 1}`).toBe(true) }
  /** a move of yours picked from the engine's own list */
  const play = (t: Tut, pick: (a: any) => boolean) => {
    const e = expandActions(t.g, 0, GEN).find((x) => pick(x.action))
    expect(e, 'a legal move').toBeTruthy()
    expect(applyAction(t.g, 0, e!.action).ok).toBe(true)
  }
  const castOf = (t: Tut, name: string) => (a: any) => a.t === 'castSpell' && t.g.cards[a.cardId]?.name === name
  const attack = (t: Tut, key: string): Action => ({ t: 'moveAttack', unitId: t.ids[key], path: [{ x: 2, y: 3, region: 'surface' }], attack: { unit: t.ids.foe } })
  const shrine = (t: Tut) => Object.values(t.g.sites).find((x) => x.name === "Pilgrim's Shrine")!

  it('the Lord of Fear leaves the Shrine with its Ward, because the Saint is watching', () => {
    const t = lesson.build()
    setUp(t, 5)
    expect(t.g.units[t.ids.lord]).toMatchObject({ x: 2, y: 2, controller: 1, ward: true })
    expect(shrine(t).ward).toBeFalsy()
  })

  it('without the Saint the Demon is Evil: it takes no Ward, and the Shrine keeps its own', () => {
    const t = lesson.build()
    delete t.g.units[t.ids.saint]
    setUp(t, 5)
    expect(t.g.units[t.ids.lord].ward).toBeFalsy()
    expect(shrine(t).ward).toBe(true)
  })

  it('one Bane of Aventis on the square in front takes both, and from there the win is forced', () => {
    const t = lesson.build()
    setUp(t, 6)
    expect(t.g.units[t.ids.lord].controller).toBe(0)
    expect(t.g.units[t.ids.saint].controller).toBe(0)
    expect(solve(t.g, 0)).toMatchObject({ win: true, capped: false })
  })

  it('the Bane one square further back takes only the Lord of Fear, which is not enough', () => {
    const t = lesson.build()
    setUp(t, 5)
    play(t, (a) => castOf(t, 'Bane of Aventis')(a) && a.at?.x === 2 && a.at?.y === 1)
    expect(t.g.units[t.ids.lord].controller).toBe(0)
    expect(t.g.units[t.ids.saint].controller).toBe(1)
    expect(solve(t.g, 0)).toMatchObject({ win: false, capped: false })
  })

  it('Displace on the barricade and the Bane on the Saint leaves you an attacker short', () => {
    const t = lesson.build()
    play(t, (a) => castOf(t, 'Displace')(a) && a.targets?.[0] === t.ids.wall)
    if (t.g.prompts[0]?.player === 0) play(t, (a) => a.t === 'prompt')
    expect(t.g.artifacts[t.ids.wall]).not.toMatchObject({ x: 2, y: 3 })
    play(t, (a) => castOf(t, 'Bane of Aventis')(a) && a.at?.x === 2 && a.at?.y === 2)
    expect(t.g.units[t.ids.saint].controller).toBe(0)
    expect(solve(t.g, 0)).toMatchObject({ win: false, capped: false })
  })

  it('my defence: nobody steps in behind the barricade, then two guards together against the Lord of Fear', () => {
    const t = lesson.build()
    setUp(t, 6)
    expect(applyAction(t.g, 0, attack(t, 'lord')).ok).toBe(true)
    let a = foeMove(lesson, 0, t)
    expect(a).toMatchObject({ t: 'prompt', choice: [] })
    expect(applyAction(t.g, 1, a).ok).toBe(true)
    expect(t.g.artifacts[t.ids.wall]).toBeUndefined() // six damage: the barricade is gone
    expect(t.g.winner).toBeNull()
    expect(applyAction(t.g, 0, attack(t, 'rat')).ok).toBe(true)
    // the solver's list of my answers includes the pair (the engine's own list offers one guard at a time)
    expect(defenderAnswers(t.g, 1).some((e) => Array.isArray((e.action as any).choice) && (e.action as any).choice.length === 2)).toBe(true)
    a = foeMove(lesson, 0, t)
    expect((a as any).choice).toHaveLength(2)
    expect(applyAction(t.g, 1, a).ok).toBe(true)
    expect(t.g.prompts[0]).toMatchObject({ kind: 'stayInFight', player: 1 })
    a = foeMove(lesson, 0, t)
    expect(a).toMatchObject({ choice: false })
    expect(applyAction(t.g, 1, a).ok).toBe(true)
    for (let k = 0; k < 4 && t.g.prompts[0]?.player === 0; k++) expect(applyAction(t.g, 0, lesson.steps[0].solve!(t)!).ok).toBe(true) // the Rat's damage
    expect(t.g.winner).toBeNull()
    expect(applyAction(t.g, 0, attack(t, 'saint')).ok).toBe(true) // nobody is left to stop the third attack
    expect(t.g.winner).toBe(0)
  })

  it('the Rat going in first is spent on the barricade', () => {
    const t = lesson.build()
    expect(applyAction(t.g, 0, attack(t, 'rat')).ok).toBe(true)
    const a = foeMove(lesson, 0, t)
    expect(a).toMatchObject({ t: 'prompt', choice: [] })
    expect(applyAction(t.g, 1, a).ok).toBe(true)
    expect(t.g.winner).toBeNull()
    expect(t.g.artifacts[t.ids.wall]).toBeTruthy() // one damage: prevented, and the barricade stands
  })
})

