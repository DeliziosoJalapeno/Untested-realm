// The Savior's "(1) → Ward a minion that was summoned this turn" declares its target up front, and unit
// abilities like that were listed only for the puzzle solver. So the Thinking computer was never offered it
// and played a Ward deck without Warding anything. The move generator now lists it for the search too.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, giveMana, summonCard } from './helpers'
import { expandActions, applyAction, type GameState, type PlayerId } from '../src'

const asSavior = (g: GameState, seat: PlayerId) => { g.units[g.players[seat].avatarUnitId]!.name = 'Savior' }
const saves = (g: GameState, seat: PlayerId) =>
  expandActions(g, seat).map((e) => e.action as any).filter((a) => a.t === 'activate' && a.ability === 'save')

describe("Savior's Ward ability is offered to the search", () => {
  it('lists one Ward action per minion summoned this turn, and none for older minions', () => {
    const g = newGame(); keepBoth(g); asSavior(g, 0)
    const old = summonCard(g, 0, 'Land Surveyor', 0, 0)
    old.enteredTurn = g.turn - 2
    giveMana(g, 0, 3)
    expect(saves(g, 0)).toHaveLength(0) // nothing was summoned this turn

    const fresh = summonCard(g, 0, 'Albespine Pikemen', 0, 0)
    fresh.enteredTurn = g.turn
    const offered = saves(g, 0)
    expect(offered).toHaveLength(1)
    expect(offered[0].sourceId).toBe(g.players[0].avatarUnitId)
    expect(offered[0].targets).toEqual([fresh.id])
  })

  it('the listed action is accepted by the engine and Wards the minion', () => {
    const g = newGame(); keepBoth(g); asSavior(g, 0)
    const fresh = summonCard(g, 0, 'Albespine Pikemen', 0, 0)
    fresh.enteredTurn = g.turn
    giveMana(g, 0, 1)
    const [a] = saves(g, 0)
    expect(applyAction(g, 0, a).ok).toBe(true)
    expect(g.units[fresh.id]!.ward).toBe(true)
  })

  it('is not listed without the mana to pay for it', () => {
    const g = newGame(); keepBoth(g); asSavior(g, 0)
    const fresh = summonCard(g, 0, 'Albespine Pikemen', 0, 0)
    fresh.enteredTurn = g.turn
    g.players[0].mana = 0
    expect(saves(g, 0)).toHaveLength(0)
  })

  it('other unit abilities with up-front targets stay out of the search (unchanged)', () => {
    const g = newGame(); keepBoth(g)
    g.units[g.players[0].avatarUnitId]!.name = 'Frost Mage'
    const foe = summonCard(g, 1, 'Albespine Pikemen', 0, 0)
    foe.enteredTurn = g.turn - 2
    giveMana(g, 0, 5)
    expect(expandActions(g, 0).some((e) => (e.action as any).ability === 'encase')).toBe(false)
  })
})
