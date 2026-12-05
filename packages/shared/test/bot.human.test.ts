// The user's habits (bot/human.ts), each checked against hands and positions from their archived games.
import { describe, it, expect } from 'vitest'
import { createGame, featuredDecks, type GameState } from '../src'
import { isBasicSite, humanFirstSite, humanDrawPile, curveMulligan } from '../src/bot/human'
import { hostileSiteWeight } from '../src/bot/eval'
import { placeSite } from './helpers'

const deck = featuredDecks.find((d) => d.name === 'Fire Necromancer')!
const foe = featuredDecks.find((d) => d.name === 'Fire Pathfinder')!

function withHand(names: string[]): GameState {
  const g = createGame([deck, foe], ['You', 'Bot'], 7, 0)
  g.players[0].hand = names.map((name, i) => { const id = `h${i}`; g.cards[id] = { id, name, owner: 0 } as any; return id })
  return g
}
const sentBack = (names: string[]) => { const g = withHand(names); return curveMulligan(g, 0).map((id) => g.cards[id].name).sort() }

describe("the user's habits", () => {
  it('knows a plain site', () => {
    expect(isBasicSite('Mountain Peaks')).toBe(true)
    expect(isBasicSite('Ruins')).toBe(true)
    expect(isBasicSite('Wuthering Heights')).toBe(false)
    expect(isBasicSite('Sissi Marksmen')).toBe(false)
  })

  it('puts a plain site under the Avatar, and keeps defensive sites for the front', () => {
    const first = (names: string[]) => { const g = withHand(names); const id = humanFirstSite(g, g.players[0].hand, (n) => hostileSiteWeight(n) > 0); return id && g.cards[id].name }
    expect(first(['Lone Tower', 'Mountain Peaks', 'Open Mausoleum'])).toBe('Mountain Peaks')
    expect(first(['Funeral Pyre', 'Ruins', 'Gothic Tower'])).toBe('Ruins')
    expect(first(['Bottomless Pit', 'Perilous Bridge', 'Dark Tower'])).toBe('Dark Tower')
  })

  it('draws a site while none is in hand and fewer than five are in play', () => {
    const g = withHand(['Sissi Marksmen', 'Phase Assassin'])
    expect(humanDrawPile(g, 0)).toBe('atlas')
    for (let x = 0; x < 5; x++) placeSite(g, 0, 'Mountain Peaks', x, 0)
    expect(humanDrawPile(g, 0)).toBe('spellbook')
    const h = withHand(['Sissi Marksmen', 'Lone Tower'])
    expect(humanDrawPile(h, 0)).toBe('spellbook')
  })

  it('mulligans for a curve, the way the user did', () => {
    // the user's hands (Interrogator decks, Nov–Dec 2026)
    expect(sentBack(['Ruins', 'Funeral Pyre', 'River of Blood', 'Grapple Shot', 'When the Peaks Fell', 'Infiltrate']))
      .toEqual(['Grapple Shot', 'Infiltrate', 'When the Peaks Fell'])
    expect(sentBack(['Dark Tower', 'Troll Bridge', 'Wuthering Heights', 'Vampire Bats', 'The White Death', 'Whirling Blades']))
      .toEqual(['Whirling Blades'])
    expect(sentBack(['Springstem Meadow', 'Wuthering Heights', 'Lighthouse', 'Grapple Shot', 'Sissi Marksmen', 'Phase Assassin']))
      .toEqual(['Grapple Shot'])
    expect(sentBack(['Spore Spouts', 'Deep Sea', 'Peculiar Port', 'Fine Courser', 'Jussi Puffins', 'Highland Falconer']))
      .not.toContain('Highland Falconer')
  })

  it('keeps a curve of cheap minions and plain sites', () => {
    expect(sentBack(['Ruins', 'Lighthouse', 'Mountain Peaks', 'Sissi Marksmen', 'Phase Assassin', 'Gibbous Nightgaunts'])).toEqual([])
  })
})
