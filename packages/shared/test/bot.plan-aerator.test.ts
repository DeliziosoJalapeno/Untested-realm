// Deck game plan "Air wall Interrogator" (bot/plans.ts), taken from the user's four wins with Aerator
// against the Thinking bot. Its mulligan must send back exactly what the user sent back from those four
// opening hands; the first site is a utility site, never Perilous Bridge; and the wall eval rewards
// Perilous Bridge directly in front of the Avatar.
import { describe, it, expect } from 'vitest'
import { createGame, featuredDecks, type GameState } from '../src'
import { deckPlanFor, planMulligan, planFirstSite, planWallScore, planWallActive, AIR_WALL_INTERROGATOR } from '../src/bot/plans'
import { placeSite } from './helpers'
import { explainEval } from '../src/bot/eval'

const aerator = featuredDecks.find((d) => d.name === 'Aerator Sissi')!
const other = featuredDecks.find((d) => d.name === 'Fire Necromancer')!

const pathfinder = featuredDecks.find((d) => d.name === 'Fire Pathfinder')!

function withHand(names: string[], foe = other): GameState {
  const g = createGame([aerator, foe], ['You', 'Bot'], 7, 0)
  g.players[0].hand = names.map((name, i) => { const id = `h${i}`; g.cards[id] = { id, name, owner: 0 } as any; return id })
  return g
}
const sentBack = (names: string[], foe = other) => { const g = withHand(names, foe); return planMulligan(AIR_WALL_INTERROGATOR, g, 0).map((id) => g.cards[id].name).sort() }

describe('Air wall Interrogator plan', () => {
  it('is the plan of Aerator Sissi, and not of Fire Necromancer', () => {
    const g = createGame([aerator, other], ['You', 'Bot'], 7, 0)
    expect(deckPlanFor(g, 0)?.name).toBe('Air wall Interrogator')
    expect(deckPlanFor(g, 1)).toBeNull()
  })

  it('mulligans the four opening hands the way the user did', () => {
    expect(sentBack(['Perilous Bridge', 'Open Mausoleum', 'Lone Tower', 'Lightning Bolt', 'Gossamer Ghost', 'Cloud Spirit']))
      .toEqual(['Cloud Spirit', 'Lightning Bolt', 'Lone Tower'])
    expect(sentBack(['Perilous Bridge', 'Lone Tower', "Old Mortimer's Den", 'Gossamer Ghost', 'Torshammar Trinket', 'Hounds of Ondaros']))
      .toEqual(['Hounds of Ondaros', "Old Mortimer's Den", 'Torshammar Trinket'])
    expect(sentBack(['Updraft Ridge', 'River Rapids', 'Gothic Tower', 'Chaos Twister', 'Legion of Gall', 'Blightstone']))
      .toEqual(['Blightstone', 'Chaos Twister', 'River Rapids'])
    expect(sentBack(['Bottomless Pit', 'Mirror Realm', 'Open Mausoleum', 'Phase Assassin', 'Sissi Marksmen', 'Gibbous Nightgaunts']))
      .toEqual(['Bottomless Pit', 'Mirror Realm', 'Open Mausoleum'])
  })

  it('keeps Perilous Bridge and the cheap evasive units even in a weak hand', () => {
    const back = sentBack(['Perilous Bridge', 'Gossamer Ghost', 'Phase Assassin', 'Sissi Marksmen', 'Thundering Giant', 'Mountain Peaks'])
    expect(back).toEqual(['Mountain Peaks', 'Thundering Giant'])
  })

  it('plays a utility site first, never Perilous Bridge', () => {
    const g = withHand(['Perilous Bridge', 'Bottomless Pit', 'Gothic Tower'])
    expect(g.cards[planFirstSite(AIR_WALL_INTERROGATOR, g, g.players[0].hand)!].name).toBe('Gothic Tower')
  })

  it('scores Perilous Bridge in front of the Avatar above the same site on the back row', () => {
    const front = withHand([]); const av = front.units[front.players[0].avatarUnitId]
    placeSite(front, 0, 'Perilous Bridge', av.x, 1)
    const back = withHand([])
    placeSite(back, 0, 'Perilous Bridge', av.x === 0 ? 1 : av.x - 1, 0)
    expect(planWallScore(AIR_WALL_INTERROGATOR, front, 0)).toBe(2)
    expect(planWallScore(AIR_WALL_INTERROGATOR, back, 0)).toBe(0)
  })

  describe('against a Pathfinder (the user\'s five Fire Pathfinder games)', () => {
    it('mulligans those hands the way the user did', () => {
      expect(sentBack(['Darkest Dungeon', 'Bottomless Pit', 'Free City', 'Toolbox', 'Whirling Blades', 'The Black Plague'], pathfinder))
        .toEqual(['Bottomless Pit', 'Darkest Dungeon', 'Whirling Blades'])
      expect(sentBack(['Mountain Peaks', 'Dark Tower', 'Wuthering Heights', 'Phase Assassin', 'Whirling Blades', 'Chaos Twister'], pathfinder))
        .toEqual(['Chaos Twister', 'Whirling Blades', 'Wuthering Heights'])
      expect(sentBack(['Mountain Peaks', 'Updraft Ridge', 'Gothic Tower', 'Lightning Bolt', 'Vampire Bats', 'Phase Assassin'], pathfinder))
        .toEqual([]) // the hand they kept, and won with
      expect(sentBack(['The Manor at Daperyll Hill', 'Dark Tower', 'Open Mausoleum', 'Blink', 'Toolbox', 'Torshammar Trinket'], pathfinder))
        .toEqual(['Blink', 'Open Mausoleum', 'Toolbox'])
      // the one miss of five: the user kept Whirling Blades here, having sent it back the other two times
      expect(sentBack(["Old Mortimer's Den", 'Lone Tower', 'Mountain Peaks', 'Whirling Blades', 'Sissi Marksmen', 'Chaos Twister'], pathfinder))
        .toEqual(['Chaos Twister', "Old Mortimer's Den", 'Whirling Blades'])
    })

    it('goes for the Pathfinder: filling a square it could blaze into scores better', () => {
      const open = withHand([], pathfinder); const pf = open.units[open.players[1].avatarUnitId]
      const shut = withHand([], pathfinder)
      placeSite(shut, 0, 'Lone Tower', pf.x, pf.y - 1) // the square in front of the Pathfinder
      const t0 = explainEval(open, 0).terms, t1 = explainEval(shut, 0).terms
      expect(t0.planBlazeRoom).toBeLessThan(0)
      expect(t1.planBlazeRoom!).toBeGreaterThan(t0.planBlazeRoom!)
      expect(explainEval(withHand([]), 0).terms.planBlazeRoom).toBeUndefined() // only against a Pathfinder
    })

    it('builds no wall', () => {
      const g = withHand([], pathfinder); const av = g.units[g.players[0].avatarUnitId]
      placeSite(g, 0, 'Perilous Bridge', av.x, 1)
      expect(planWallActive(AIR_WALL_INTERROGATOR, g, 0)).toBe(false)
      expect(planWallScore(AIR_WALL_INTERROGATOR, g, 0)).toBe(0)
      expect(planWallActive(AIR_WALL_INTERROGATOR, withHand([]), 0)).toBe(true) // Fire Necromancer: wall on
    })
  })
})
