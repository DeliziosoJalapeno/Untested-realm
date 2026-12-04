// Bot eval: a defensive site (Bottomless Pit, Old Mortimer's Den, The Void, …) is worth the most on its
// controller's FRONT row, screening the Avatar; on the back row, beside the Avatar, it blocks almost
// nothing. And a minion that would die entering one is no threat to raze it, so it doesn't count toward
// exposedSite — which used to push the bot to keep its walls at the back.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite } from './helpers'
import { explainEval } from '../src/bot/eval'

const hostile = (g: any) => explainEval(g, 0).terms.hostileSite ?? 0

describe('defensive sites belong on the front row', () => {
  it('Bottomless Pit scores more on my front row than on my back row', () => {
    const front: any = newGame(); keepBoth(front)
    const av = front.units[front.players[0].avatarUnitId]
    placeSite(front, 0, 'Bottomless Pit', av.x, 1)
    const back: any = newGame(); keepBoth(back)
    placeSite(back, 0, 'Bottomless Pit', av.x === 0 ? 1 : av.x - 1, 0)
    expect(hostile(front)).toBeGreaterThan(hostile(back) * 2)
  })

  it('The Void, Old Mortimer\'s Den and Perilous Bridge count as defensive sites', () => {
    for (const name of ['The Void', "Old Mortimer's Den", 'Perilous Bridge']) {
      const g: any = newGame(); keepBoth(g)
      placeSite(g, 0, name, 2, 1)
      expect(hostile(g), name).toBeGreaterThan(0)
    }
  })

  it('a ground minion that would die entering my Bottomless Pit does not threaten it', () => {
    const pit: any = newGame(); keepBoth(pit)
    placeSite(pit, 0, 'Bottomless Pit', 2, 1)
    summonCard(pit, 1, 'Escyllion Cyclops', 2, 2).enteredTurn = -1
    expect(Math.abs(explainEval(pit, 0).terms.exposedSite ?? 0)).toBe(0)
    const town: any = newGame(); keepBoth(town)
    placeSite(town, 0, 'Rustic Village', 2, 1)
    summonCard(town, 1, 'Escyllion Cyclops', 2, 2).enteredTurn = -1
    expect(explainEval(town, 0).terms.exposedSite ?? 0).toBeLessThan(0)
  })
})
