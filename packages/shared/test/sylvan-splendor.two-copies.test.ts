// Sylvan Splendor: "Whenever you cast a Beast or Faerie to an affected site, draw a spell." Only a CAST counts,
// which the engine marks (flow.castEntering) while the entry triggers fire. With two Splendors on the same
// site, both would act, so you are first asked to order them -- and the marker was gone by the time they
// resolved, so neither drew. Each copy must draw.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, injectToHand, waiveThreshold, act, answer } from './helpers'
import { type GameState } from '../src'
import '../src/cards/scripts/index'

function castBoarsUnder(copies: number) {
  const g = newGame() as GameState; keepBoth(g); waiveThreshold(g, 0)
  for (const s of Object.values(g.sites)) delete g.sites[s.id]
  placeSite(g, 0, 'Rustic Village', 2, 3)
  for (let i = 0; i < copies; i++) {
    g.cards[`css${i}`] = { id: `css${i}`, name: 'Sylvan Splendor', owner: 0 } as any
    g.auras[`ass${i}`] = { id: `ass${i}`, cardId: `css${i}`, name: 'Sylvan Splendor', controller: 0, owner: 0, squares: [{ x: 2, y: 3 }] } as any
  }
  const avatar = g.units[g.players[0].avatarUnitId]; avatar.x = 2; avatar.y = 3
  const cardId = injectToHand(g, 0, 'Wild Boars')
  g.players[0].mana += 20
  const hand = g.players[0].hand.length
  act(g, 0, { t: 'castSpell', cardId, casterId: avatar.id, at: { x: 2, y: 3 } } as any)
  return { g, hand }
}

describe('Sylvan Splendor draws for each copy', () => {
  it('one copy: casting a Beast to the site draws a spell', () => {
    const { g, hand } = castBoarsUnder(1)
    expect(g.players[0].hand.length).toBe(hand - 1 + 1)
  })

  it('two copies on the same site: you order them, and each draws a spell', () => {
    const { g, hand } = castBoarsUnder(2)
    expect(g.prompts[0]?.kind, 'both act, so you order them').toBe('orderCards')
    answer(g, [0, 1])
    expect(g.players[0].hand.length, 'the Boars left the hand, two spells came in').toBe(hand - 1 + 2)
  })
})
