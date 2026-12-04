// Deck game plan "Air wall Interrogator" (bot/plans.ts), taken from the user's four wins with Aerator
// against the Thinking bot. Its mulligan must send back exactly what the user sent back from those four
// opening hands; the first site is a utility site, never Perilous Bridge; and the wall eval rewards
// Perilous Bridge directly in front of the Avatar.
import { describe, it, expect } from 'vitest'
import { createGame, featuredDecks, type GameState } from '../src'
import { deckPlanFor, planMulligan, planFirstSite, planWallScore, AIR_WALL_INTERROGATOR } from '../src/bot/plans'
import { placeSite } from './helpers'

const aerator = featuredDecks.find((d) => d.name === 'Aerator Sissi')!
const other = featuredDecks.find((d) => d.name === 'Fire Necromancer')!

function withHand(names: string[]): GameState {
  const g = createGame([aerator, other], ['You', 'Bot'], 7, 0)
  g.players[0].hand = names.map((name, i) => { const id = `h${i}`; g.cards[id] = { id, name, owner: 0 } as any; return id })
  return g
}
const sentBack = (names: string[]) => { const g = withHand(names); return planMulligan(AIR_WALL_INTERROGATOR, g, 0).map((id) => g.cards[id].name).sort() }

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
})
