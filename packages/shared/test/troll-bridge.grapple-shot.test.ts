// Troll Bridge: 'The first time a lone enemy enters here each turn, strike it unless they discard a card.'
// Grapple Shot: 'An ally shoots a projectile. If it hits a unit, the ally is dragged to that location, and
// may strike the hit unit when it arrives.'
// Bug report: a minion grappled over (or onto) an enemy Troll Bridge was always struck, even after paying
// the toll. A drag takes steps (Codex, Storyline), so a bridge on the way IS entered and asks its toll;
// paying it must spare the unit, and the drag / arrival strike resume only once the toll is settled.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, summonCard, castMagic, waiveThreshold, answer } from './helpers'
import { type GameState } from '../src'
import '../src/cards/scripts/index'

// ally Escyllion Cyclops (6/6, survives a strike) at (0,2); a bridge of player 1's at `bridgeX`; the
// grapple target (an enemy Bone Jumble) at (3,2)
function setup(bridgeX: number) {
  const g = newGame() as GameState; keepBoth(g)
  for (const x of [0, 1, 2, 3]) if (x !== bridgeX) placeSite(g, 0, 'Rustic Village', x, 2)
  placeSite(g, 1, 'Troll Bridge', bridgeX, 2)
  const ally = summonCard(g, 0, 'Escyllion Cyclops', 0, 2); ally.enteredTurn = -1
  const foe = summonCard(g, 1, 'Bone Jumble', 3, 2); foe.enteredTurn = -1
  waiveThreshold(g, 0)
  castMagic(g, 0, 'Grapple Shot', { targets: [ally.id] })
  answer(g, 'e') // fire east
  return { g, ally, foe }
}

describe('Troll Bridge vs Grapple Shot', () => {
  for (const [where, bridgeX] of [['passed over', 1], ['at the destination', 3]] as const) {
    it(`bridge ${where}: paying the toll spares the dragged ally`, () => {
      const { g, ally, foe } = setup(bridgeX)
      expect(g.prompts[0]?.cont).toBe('script:Troll Bridge:toll')
      expect(g.prompts[0]?.player).toBe(0)
      const hand = [...g.players[0].hand]
      answer(g, [0]) // pay
      expect(g.players[0].hand).toEqual(hand.slice(1))
      expect(g.units[ally.id].damage, 'the troll did not strike').toBe(0)
      // the drag finished and the arrival strike is offered
      expect(g.units[ally.id].x).toBe(3)
      expect(g.prompts[0]?.cont).toBe('script:Grapple Shot:land')
      answer(g, true)
      expect(g.units[foe.id]).toBeUndefined()
      expect(g.units[ally.id].damage).toBe(0)
      expect(g.prompts.length).toBe(0)
    })

    it(`bridge ${where}: declining the toll means one strike`, () => {
      const { g, ally } = setup(bridgeX)
      answer(g, [])
      expect(g.units[ally.id].damage).toBe(3)
      expect(g.units[ally.id].x).toBe(3)
      expect(g.prompts[0]?.cont).toBe('script:Grapple Shot:land')
    })
  }

  it('an ally grappled off its carrier crosses the bridge alone: it is tolled', () => {
    const g = newGame() as GameState; keepBoth(g)
    for (const x of [0, 2, 3]) placeSite(g, 0, 'Rustic Village', x, 2)
    placeSite(g, 1, 'Troll Bridge', 1, 2)
    const carrier = summonCard(g, 0, 'Escyllion Cyclops', 0, 2); carrier.enteredTurn = -1
    const ally = summonCard(g, 0, 'Bone Jumble', 0, 2); ally.enteredTurn = -1
    carrier.carryingUnits = [ally.id]; ally.carriedBy = carrier.id
    summonCard(g, 1, 'Bone Jumble', 3, 2).enteredTurn = -1
    waiveThreshold(g, 0)
    castMagic(g, 0, 'Grapple Shot', { targets: [ally.id] })
    answer(g, 'e')
    expect(g.prompts[0]?.cont, 'the carrier stayed behind, so the ally enters alone').toBe('script:Troll Bridge:toll')
  })
})
