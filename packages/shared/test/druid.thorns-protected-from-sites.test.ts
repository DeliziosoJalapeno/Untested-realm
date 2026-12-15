// Druid FAQ: the flipped Druid's thorns are the SITE's ability and the site deals the damage. So a unit
// Protected from sites (Key to the City's bearer, a Highgate Guide's ally) takes none of it.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, summonCard, giveArtifact, act, settlePrompts } from './helpers'
import { avatarOf, type GameState } from '../src'
import '../src/cards/scripts/index'

function board() {
  const g: GameState = newGame(); keepBoth(g)
  const av = avatarOf(g, 1); av.name = 'Druid'; (av as any).flipped = true; av.x = 1; av.y = 1; av.region = 'surface'
  placeSite(g, 1, 'Rustic Village', 2, 1) // allied to the Druid, nearby it
  placeSite(g, 0, 'Rustic Village', 3, 1)
  return g
}
const walkIn = (g: GameState, id: string) => { act(g, 0, { t: 'moveAttack', unitId: id, path: [{ x: 2, y: 1, region: 'surface' }] } as any); settlePrompts(g) }

describe('flipped Druid thorns vs Protected from sites', () => {
  it('an unprotected enemy walking in takes 1', () => {
    const g = board()
    const foe = summonCard(g, 0, 'Stygian Archers', 3, 1); foe.enteredTurn = -1
    walkIn(g, foe.id)
    expect(foe.damage).toBe(1)
  })

  it('a Key to the City bearer takes none', () => {
    const g = board()
    const foe = summonCard(g, 0, 'Stygian Archers', 3, 1); foe.enteredTurn = -1
    giveArtifact(g, foe, 'Key to the City')
    walkIn(g, foe.id)
    expect({ x: foe.x, damage: foe.damage ?? 0 }).toEqual({ x: 2, damage: 0 })
  })

  it("a Highgate Guide's ally takes none", () => {
    const g = board()
    const guide = summonCard(g, 0, 'Highgate Guide', 3, 2); guide.enteredTurn = -1
    placeSite(g, 0, 'Rustic Village', 3, 2)
    const foe = summonCard(g, 0, 'Stygian Archers', 3, 1); foe.enteredTurn = -1
    walkIn(g, foe.id)
    expect({ x: foe.x, damage: foe.damage ?? 0 }).toEqual({ x: 2, damage: 0 })
  })
})
