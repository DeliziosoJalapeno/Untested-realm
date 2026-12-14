// An OVERSIZED attacker engaging its target on a NON-anchor part: the defend window measures defender
// eligibility from the shared square, and the defenders' pick must use that same square. It used to re-derive
// the fight square from the attacker's anchor, so a defender standing with the target was sent off to the
// anchor -- or, if it "can't move to defend" (Skeleton), silently dropped, leaving the attack undefended.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, fillSites, act, answer } from './helpers'
import { type GameState } from '../src'
import '../src/cards/scripts/index'

function board(defenderName: string) {
  const g = newGame() as GameState; keepBoth(g); fillSites(g, 0)
  // a 2x2 attacker anchored at (0,0): it covers (0,0)-(1,1)
  const giant = summonCard(g, 0, 'Foot Soldier', 0, 0); giant.size = '2x2'; giant.enteredTurn = -1
  // its target and a would-be defender share the non-anchor square (1,1)
  const target = summonCard(g, 1, 'Foot Soldier', 1, 1); target.enteredTurn = -1
  const defender = summonCard(g, 1, defenderName, 1, 1); defender.enteredTurn = -1
  return { g, giant, target, defender }
}

function attackAndDefend(g: GameState, giantId: string, targetId: string, defenderId: string) {
  act(g, 0, { t: 'moveAttack', unitId: giantId, path: [], attack: { unit: targetId } })
  const p: any = g.prompts[0]
  expect(p?.kind, 'the defend window opens').toBe('defend')
  expect(p.data.attackLocation).toMatchObject({ x: 1, y: 1 })
  expect(p.data.candidates, 'the defender at the fight square is offered').toContain(defenderId)
  answer(g, [defenderId])
}

describe('defending against an oversized attacker engaged on a non-anchor part', () => {
  it("a \"can't move to defend\" minion at the fight square defends in place", () => {
    const { g, giant, target, defender } = board('Skeleton')
    attackAndDefend(g, giant.id, target.id, defender.id)
    expect(g.log.some((l) => l.msg === 'Skeleton defends!'), 'the Skeleton joined the fight').toBe(true)
    expect(g.units[defender.id]?.tapped ?? true, 'it tapped to defend (or died in the fight)').toBe(true)
  })

  it('a defender already at the fight square is not walked to the attacker\'s anchor', () => {
    const { g, giant, target, defender } = board('Foot Soldier')
    attackAndDefend(g, giant.id, target.id, defender.id)
    expect(g.log.some((l) => l.msg === 'Foot Soldier defends!')).toBe(true)
    const d = g.units[defender.id]
    if (d) expect({ x: d.x, y: d.y }, 'it stayed on the fight square').toEqual({ x: 1, y: 1 })
  })
})

// The same on the defending side: "at the fight" means covering the fight square with ANY part, as the defend
// window judges it -- not having the anchor there.
describe('an oversized defender or target covering the fight square with a non-anchor part', () => {
  it('an oversized defender already at the fight square defends in place, not walked in by its anchor', () => {
    const g = newGame() as GameState; keepBoth(g); fillSites(g, 0)
    const attacker = summonCard(g, 0, 'Foot Soldier', 1, 1); attacker.enteredTurn = -1
    const target = summonCard(g, 1, 'Foot Soldier', 1, 1); target.enteredTurn = -1
    // a 2x2 defender anchored at (0,0): its (1,1) part stands at the fight
    const giant = summonCard(g, 1, 'Foot Soldier', 0, 0); giant.size = '2x2'; giant.enteredTurn = -1
    act(g, 0, { t: 'moveAttack', unitId: attacker.id, path: [], attack: { unit: target.id } })
    const p: any = g.prompts[0]
    expect(p?.kind).toBe('defend')
    expect(p.data.candidates).toContain(giant.id)
    answer(g, [giant.id])
    expect(g.log.some((l) => l.msg === 'Foot Soldier defends!')).toBe(true)
    const d = g.units[giant.id]
    if (d) expect({ x: d.x, y: d.y }, 'it stayed where it was').toEqual({ x: 0, y: 0 })
  })

  it('Lord of Fear: a lone defender beside an oversized attacked minion is not defending alone', () => {
    const g = newGame() as GameState; keepBoth(g); fillSites(g, 0)
    const lord = summonCard(g, 0, 'Lord of Fear', 1, 1); lord.enteredTurn = -1
    // the attacked minion is 2x2 anchored at (0,0), engaged on its (1,1) part
    const victim = summonCard(g, 1, 'Foot Soldier', 0, 0); victim.size = '2x2'; victim.enteredTurn = -1
    const defender = summonCard(g, 1, 'Foot Soldier', 1, 1); defender.enteredTurn = -1
    act(g, 0, { t: 'moveAttack', unitId: lord.id, path: [], attack: { unit: victim.id } })
    expect((g.prompts[0] as any)?.kind).toBe('defend')
    answer(g, [defender.id])
    expect(g.log.some((l) => l.msg.includes('Terror grips')), 'the attacked minion still fights beside it').toBe(false)
    expect(g.log.some((l) => l.msg === 'Foot Soldier defends!')).toBe(true)
  })
})
