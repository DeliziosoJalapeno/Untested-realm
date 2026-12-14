// The roll for the first turn: createGame records the d20 each seat rolled. The numbers follow from the
// seed and from who goes first; they decide nothing and take nothing from the shuffle's random stream.
import { describe, it, expect } from 'vitest'
import { createGame, openingRollFor, starterDecks, viewFor } from '../src'

describe('opening roll', () => {
  it('gives the first player the higher of two different d20 results', () => {
    const seen = new Set<number>()
    for (let seed = 0; seed < 4000; seed++) {
      for (const first of [0, 1] as const) {
        const roll = openingRollFor(seed * 7919 + 13, first)
        for (const n of roll) { expect(Number.isInteger(n) && n >= 1 && n <= 20).toBe(true); seen.add(n) }
        expect(roll[first]).toBeGreaterThan(roll[1 - first])
      }
    }
    expect(seen.size).toBe(20)
  })

  it('is the same pair for the same seed, mirrored when the other seat goes first', () => {
    const a = openingRollFor(123456, 0)
    expect(openingRollFor(123456, 0)).toEqual(a)
    expect(openingRollFor(123456, 1)).toEqual([a[1], a[0]])
  })

  it('is on the game and in both players\' views, and leaves the deal untouched', () => {
    const g = createGame([starterDecks[0], starterDecks[1]], ['A', 'B'], 42, 1)
    expect(g.openingRoll).toEqual(openingRollFor(42, 1))
    expect(viewFor(g, 0).openingRoll).toEqual(g.openingRoll)
    expect(viewFor(g, 1).openingRoll).toEqual(g.openingRoll)
    // the same seed deals the same hands whoever goes first: the roll drew nothing from the shuffle
    const h = createGame([starterDecks[0], starterDecks[1]], ['A', 'B'], 42, 0)
    expect(h.players[0].hand.map((id) => h.cards[id].name)).toEqual(g.players[0].hand.map((id) => g.cards[id].name))
  })
})
