// The search must be able to answer the turn-start draw prompt ('spellbook' | 'atlas'). It once read
// `ids` (which only firstSite carries), found no choices, and so every rollout stopped at the
// opponent's draw — the bot never modelled the opponent's reply turn.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, act } from './helpers'
import { expandActions } from '../src'

describe('search move generation: the turn-start draw prompt', () => {
  it("offers both decks, and either answer moves the turn on", () => {
    const g = newGame(); keepBoth(g)
    act(g, 0, { t: 'endTurn' })
    const p = g.prompts[0]
    expect(p?.kind).toBe('drawDeck')
    const kids = expandActions(g, 1)
    expect(kids.map((k) => (k.action as { choice?: unknown }).choice).sort()).toEqual(['atlas', 'spellbook'])
    for (const k of kids) expect(k.next.prompts.some((q) => q.id === p.id)).toBe(false)
  })
})
