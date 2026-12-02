// Forgotten Tomb: 'Genesis → Search your top five spells for a minion to discard. Bottom the rest.'
// All five are shown as cards; only the minions are selectable (the rest greyed out). With no minion the
// window still opens, with nothing to pick and just a Close button.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, answer, actFail, placeSite } from './helpers'
import { getScript, makeCtx, type GameState } from '../src'
import '../src/cards/scripts/index'

function stack(g: GameState, names: string[]): string[] {
  const ids = names.map((name) => { const id = `ctomb${g.nextId++}`; g.cards[id] = { id, name, owner: 0 }; return id })
  g.players[0].spellbook = [...ids, ...g.players[0].spellbook]
  return ids
}
const genesis = (g: GameState) => getScript('Forgotten Tomb')!.genesis!(makeCtx(g, placeSite(g, 0, 'Forgotten Tomb', 2, 1).id, 0, []))

describe('Forgotten Tomb', () => {
  it('shows all five; only the minions are selectable', () => {
    const g = newGame() as GameState; keepBoth(g)
    stack(g, ['Lightning Bolt', 'Bone Jumble', 'Ice Lance', 'Stygian Archers', 'Lightning Bolt'])
    genesis(g)
    const d = g.prompts[0]!.data as any
    expect(g.prompts[0]!.kind).toBe('chooseCards')
    expect(d.cards).toEqual(['Lightning Bolt', 'Bone Jumble', 'Ice Lance', 'Stygian Archers', 'Lightning Bolt'])
    expect(d.selectable).toEqual([1, 3])
  })

  it('a non-minion pick is refused', () => {
    const g = newGame() as GameState; keepBoth(g)
    stack(g, ['Lightning Bolt', 'Bone Jumble', 'Ice Lance', 'Stygian Archers', 'Lightning Bolt'])
    genesis(g)
    const pr = g.prompts[0]!
    expect(actFail(g, 0, { t: 'prompt', promptId: pr.id, choice: [0] })).toMatch(/not one of the offered/)
  })

  it('discards the chosen minion and bottoms the other four', () => {
    const g = newGame() as GameState; keepBoth(g)
    const ids = stack(g, ['Lightning Bolt', 'Bone Jumble', 'Ice Lance', 'Stygian Archers', 'Lightning Bolt'])
    genesis(g)
    answer(g, [3])
    const p = g.players[0]
    expect(p.cemetery).toContain(ids[3])
    expect(p.spellbook.slice(-4)).toEqual([ids[0], ids[1], ids[2], ids[4]])
    expect(p.spellbook.slice(0, 5)).not.toContain(ids[0])
  })

  it('no minion: the cards are still shown, nothing is selectable, closing bottoms all five', () => {
    const g = newGame() as GameState; keepBoth(g)
    const ids = stack(g, ['Lightning Bolt', 'Ice Lance', 'Lightning Bolt', 'Ice Lance', 'Lightning Bolt'])
    genesis(g)
    const d = g.prompts[0]!.data as any
    expect(d.cards.length).toBe(5)
    expect(d.selectable).toEqual([])
    expect(d.skipLabel).toBe('Close')
    answer(g, [])
    expect(g.players[0].spellbook.slice(-5)).toEqual(ids)
    expect(g.players[0].cemetery.some((id) => ids.includes(id))).toBe(false)
  })
})
