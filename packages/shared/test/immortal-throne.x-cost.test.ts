// The Immortal Throne sees an X-cost spell at the X actually paid (FAQ, Assorted Animals: "if you cast it
// for 2 mana, then Immortal Throne would see it as a 2 cost spell"), judged before cost modifiers — a
// Merlin's Tower discount lowers the mana spent, not X (owner ruling 2026-11-24).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, castMagic, answer, waiveThreshold } from './helpers'
import { avatarOf, type GameState } from '../src'
import '../src/cards/scripts/index'

function throne(g: GameState, level: number): any {
  const cardId = `ca${g.nextId++}`; g.cards[cardId] = { id: cardId, name: 'The Immortal Throne', owner: 0 }
  const id = `a${g.nextId++}`
  const art = { id, cardId, name: 'The Immortal Throne', conjuredBy: 0, x: 0, y: 0, region: 'surface', carriedBy: null, tapped: false, counters: { level } }
  ;(g.artifacts as any)[id] = art
  return art
}

function setup(level: number) {
  const g = newGame() as GameState; keepBoth(g); waiveThreshold(g, 0)
  return { g, art: throne(g, level), hand: () => g.players[0].hand.length }
}

describe('The Immortal Throne and X-cost spells', () => {
  it('Arcane Barrage cast for X=2 levels a level-2 Throne', () => {
    const { g, art, hand } = setup(2)
    castMagic(g, 0, 'Arcane Barrage')
    expect(art.counters.level, 'nothing yet — X is not chosen').toBe(2)
    const before = hand()
    answer(g, '2') // X
    expect(art.counters.level).toBe(3)
    // "draw a card" = spellbook or atlas, the caster's choice
    while (g.prompts[0]?.player === 0 && hand() === before) answer(g, g.prompts[0].data.options[0])
    expect(hand(), 'the caster draws a card').toBe(before + 1)
  })

  it('Arcane Barrage cast for X=3 leaves a level-2 Throne alone', () => {
    const { g, art } = setup(2)
    castMagic(g, 0, 'Arcane Barrage')
    answer(g, '3')
    expect(art.counters.level).toBe(2)
  })

  it('an X spell no longer counts as cost 0 on a fresh Throne', () => {
    const { g, art } = setup(0)
    castMagic(g, 0, 'Arcane Barrage')
    answer(g, '1')
    expect(art.counters.level).toBe(0)
  })

  it('a cost discount does not lower X: X=3 with Merlin\'s-Tower-style "3 less" still counts as 3', () => {
    const { g, art } = setup(3)
    g.flow = g.flow ?? {}
    g.flow.spellDiscounts = [{ player: 0, amount: 3, turn: g.turn }]
    castMagic(g, 0, 'Arcane Barrage')
    answer(g, '3') // paid (0), X is still 3
    expect(art.counters.level).toBe(4)
  })

  it('Assorted Animals cast for 2 is a 2-cost spell (FAQ)', () => {
    const { g, art } = setup(2)
    castMagic(g, 0, 'Assorted Animals')
    answer(g, '2')
    expect(art.counters.level).toBe(3)
  })

  it('Twist of Fate counts as the life difference it costs', () => {
    const { g, art } = setup(4)
    avatarOf(g, 0)!.life = 16; avatarOf(g, 1)!.life = 20
    castMagic(g, 0, 'Twist of Fate')
    expect(art.counters.level).toBe(5)
  })

  it('Twist of Fate at a difference of 4 doesn\'t level a fresh Throne', () => {
    const { g, art } = setup(0)
    avatarOf(g, 0)!.life = 16; avatarOf(g, 1)!.life = 20
    castMagic(g, 0, 'Twist of Fate')
    expect(art.counters.level).toBe(0)
  })
})
