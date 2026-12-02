// "Auras occupy the surface of sites and the void" (codex): Cursed Iron's "artifacts here" are at the
// aura's locations — so a bearer standing in the void under it is seared, one burrowed beneath an
// affected site is not.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite } from './helpers'
import { getScript, makeCtx } from '../src'

function setup() {
  const g: any = newGame(); keepBoth(g)
  placeSite(g, 0, 'Active Volcano', 2, 1) // (2,1) has a site; (3,1) is the void
  g.cards['cri'] = { id: 'cri', name: 'Cursed Iron', owner: 0 }
  g.auras['ri'] = { id: 'ri', cardId: 'cri', name: 'Cursed Iron', controller: 0, squares: [{ x: 2, y: 1 }, { x: 3, y: 1 }] }
  const arm = (bearer: { id: string; x: number; y: number; region: string; carrying: string[] }, id: string) => {
    g.cards[`c${id}`] = { id: `c${id}`, name: 'Poisonous Dagger', owner: 1 }
    g.artifacts[id] = { id, cardId: `c${id}`, name: 'Poisonous Dagger', conjuredBy: 1, x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id, tapped: false }
    bearer.carrying = [id]
  }
  return { g, arm }
}

describe('Cursed Iron sears bearers at its locations', () => {
  it('a bearer in the void under it takes 1', () => {
    const { g, arm } = setup()
    const u = summonCard(g, 1, 'Stygian Archers', 2, 1); u.x = 3; u.region = 'void'
    u.modifiers.push({ kind: 'keyword', keyword: 'voidwalk', duration: 'permanent', turn: 0, sourcePlayer: 1 } as any) // it lives there
    arm(u, 'a1')
    getScript('Cursed Iron')!.endOfEveryTurn!(makeCtx(g, 'ri', 0, [], undefined, undefined, undefined, undefined, 'Cursed Iron'))
    expect(g.units[u.id].damage).toBe(1)
  })

  it('a bearer burrowed beneath an affected site is untouched', () => {
    const { g, arm } = setup()
    const u = summonCard(g, 1, 'Stygian Archers', 2, 1); u.region = 'underground'
    arm(u, 'a1')
    getScript('Cursed Iron')!.endOfEveryTurn!(makeCtx(g, 'ri', 0, [], undefined, undefined, undefined, undefined, 'Cursed Iron'))
    expect(g.units[u.id].damage).toBe(0)
  })
})
