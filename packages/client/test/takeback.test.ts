// Undo by request on this device: what a take-back would undo, and when the computer refuses it.
import { describe, it, expect } from 'vitest'
import type { GameState } from '@sorcery/shared'
import { describeTakeBack } from '../src/takeBack'

const state = (msgs: string[]) => ({ log: msgs.map((msg) => ({ turn: 3, msg })) }) as unknown as GameState

describe('take-back', () => {
  const before = JSON.stringify(state(['— Turn 3: You —']))
  it('lists what would be undone: your move and the computer\'s replies', () => {
    const t = describeTakeBack(before, state(['— Turn 3: You —', 'You cast Firebolts.', 'Computer blocks with Wild Boars.']), 'bot')
    expect(t.lines).toEqual(['You cast Firebolts.', 'Computer blocks with Wild Boars.'])
    expect(t.blocked).toBeNull()
  })
  it('the computer refuses to take back a move that revealed hidden information', () => {
    for (const line of ['You draws a card from their spellbook.', 'You reveal the top card.', 'You look at the top 3 cards.', 'You search your atlas.', 'Computer shuffles.', 'A unit is chosen at random.']) {
      const t = describeTakeBack(before, state(['— Turn 3: You —', line]), 'bot')
      expect(t.blocked, line).toMatch(/can't be taken back/)
    }
  })
  it('in pass-and-play nothing is refused: both players are at the screen', () => {
    const t = describeTakeBack(before, state(['— Turn 3: You —', 'You draws a card from their spellbook.']), 'hotseat')
    expect(t.blocked).toBeNull()
    expect(t.lines).toHaveLength(1)
  })
})
