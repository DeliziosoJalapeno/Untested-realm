// Vampire Bats: "strike damage against units heals you". Two Rivers of Blood halve that twice (2 → 0), and
// the log says so; a strike split over two units heals once for the total.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite, act, answer } from './helpers'

function setup(rivers: number) {
  const g: any = newGame(); keepBoth(g)
  placeSite(g, 0, 'Spire', 2, 2); placeSite(g, 1, 'Spire', 2, 1)
  for (let i = 0; i < rivers; i++) placeSite(g, 1, 'River of Blood', 4, i)
  const av = g.units[g.players[0].avatarUnitId]; av.life = 10
  const bats = summonCard(g, 0, 'Vampire Bats', 2, 2); bats.enteredTurn = -5
  return { g, av, bats }
}

describe('Vampire Bats and River of Blood', () => {
  it('no River: a 2-damage strike heals 2', () => {
    const { g, av, bats } = setup(0)
    const foe = summonCard(g, 1, 'Foot Soldier', 2, 1); foe.enteredTurn = -5
    act(g, 0, { t: 'moveAttack', unitId: bats.id, path: [{ x: 2, y: 1, region: 'surface' }], attack: { unit: foe.id } })
    expect(av.life).toBe(12)
  })
  it('two Rivers: the heal is quartered to 0, and the log says why', () => {
    const { g, av, bats } = setup(2)
    const foe = summonCard(g, 1, 'Foot Soldier', 2, 1); foe.enteredTurn = -5
    act(g, 0, { t: 'moveAttack', unitId: bats.id, path: [{ x: 2, y: 1, region: 'surface' }], attack: { unit: foe.id } })
    expect(av.life).toBe(10)
    expect(g.log.map((l: any) => l.msg)).toContain('2× River of Blood reduce the healing: 2 → 0.')
  })
  it('one River, strike split 1+1 over two units: heals once for 2, halved to 1', () => {
    const { g, av, bats } = setup(1)
    const a = summonCard(g, 1, 'Foot Soldier', 2, 1); a.enteredTurn = -5
    const b = summonCard(g, 1, 'Foot Soldier', 2, 1); b.enteredTurn = -5
    act(g, 0, { t: 'moveAttack', unitId: bats.id, path: [{ x: 2, y: 1, region: 'surface' }], attack: { unit: a.id } })
    if (g.prompts[0]?.kind === 'defend') answer(g, [b.id])
    if (g.prompts[0]?.kind === 'stayInFight') answer(g, true)
    const alloc = g.prompts.find((p: any) => p.kind === 'allocateDamage')
    if (alloc) answer(g, { strikerId: bats.id, allocation: { [a.id]: 1, [b.id]: 1 } })
    expect(av.life).toBe(11)
    expect(g.log.map((l: any) => l.msg)).toContain('River of Blood reduces the healing: 2 → 1.')
  })
})
