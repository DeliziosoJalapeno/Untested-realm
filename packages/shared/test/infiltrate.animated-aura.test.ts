// Infiltrate: "You control it until it no longer has Stealth." An animated aura that reverts to a mere
// enchantment is no longer a minion and has no Stealth, so the infiltrator's control ends right there:
// the reverted aura goes back to the player it was taken from (owner ruling 2026-11-23).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite } from './helpers'
import { getScript, makeCtx, deanimateExpiredAuras, checkStateBased } from '../src'
import '../src/cards/scripts/index'

function animatedAura(g: any, owner: 0 | 1) {
  const cardId = `caura${g.nextId++}`
  g.cards[cardId] = { id: cardId, name: 'The Great Drowning of Men', owner }
  const auraId = `raura${g.nextId++}`
  g.auras[auraId] = { id: auraId, cardId, name: 'The Great Drowning of Men', controller: owner, squares: [{ x: 2, y: 1 }], enteredTurn: g.turn }
  const unitId = `uaura${g.nextId++}`
  g.units[unitId] = {
    id: unitId, cardId, name: 'The Great Drowning of Men', owner, controller: owner, isAvatar: false,
    x: 2, y: 1, region: 'surface', tapped: false, damage: 0, enteredTurn: g.turn,
    modifiers: [], carrying: [], carryingUnits: [], usedThisTurn: {}, counters: { animatedAura: auraId },
  }
  g.flow = g.flow ?? {}
  g.flow.auraAnimations = [{ unitId, player: owner, turn: g.turn }]
  return { auraId, unitId }
}

describe('Infiltrate on an animated aura', () => {
  it('control ends when the aura stops being animated: the aura returns to its animator', () => {
    const g: any = newGame(); keepBoth(g)
    placeSite(g, 0, 'Rustic Village', 2, 1)
    const { auraId, unitId } = animatedAura(g, 0)
    g.cards.inf = { id: 'inf', name: 'Infiltrate', owner: 1 }
    getScript('Infiltrate')!.onCast!(makeCtx(g, 'inf', 1, [{ unit: unitId }]))
    expect(g.units[unitId].controller, 'infiltrated').toBe(1)

    g.turn += 1 // seat 0's next turn: the animation expires
    deanimateExpiredAuras(g, 0)
    checkStateBased(g)
    expect(g.units[unitId], 'the minion settled back into an aura').toBeFalsy()
    expect(g.auras[auraId].controller, 'control ended with the Stealth — the aura is seat 0\'s again').toBe(0)
    expect((g.flow.infiltrations ?? []).some((c: any) => c.unitId === unitId), 'the infiltration is over').toBe(false)
  })

  it('without an infiltration, whoever controls the minion keeps the reverted aura (unchanged)', () => {
    const g: any = newGame(); keepBoth(g)
    placeSite(g, 0, 'Rustic Village', 2, 1)
    const { auraId, unitId } = animatedAura(g, 0)
    g.units[unitId].controller = 1 // taken by some lasting control effect
    g.turn += 1
    deanimateExpiredAuras(g, 0)
    expect(g.auras[auraId].controller).toBe(1)
  })
})
