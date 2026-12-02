// Forgotten Tomb shows all five top spells; non-minions are greyed out and can't be clicked. With no minion
// among them the window still opens, showing the cards, with only a Close button (no Confirm).
import { describe, it, expect, afterEach } from 'vitest'
import { board, getScript, makeCtx, type GameState } from '@sorcery/shared'
import { GameHarness } from './harness'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

function tomb(names: string[]) {
  const g = board() as GameState; g.prompts = []; g.phase = 'main'; g.activePlayer = 0
  const ids = names.map((name) => { const id = `ctomb${g.nextId++}`; g.cards[id] = { id, name, owner: 0 }; return id })
  g.players[0].spellbook = [...ids, ...g.players[0].spellbook]
  const site = Object.values(g.sites).find((s) => s.controller === 0)!
  site.name = 'Forgotten Tomb'
  getScript('Forgotten Tomb')!.genesis!(makeCtx(g, site.id, 0, []))
  const h = new GameHarness(g).mount(); active = h
  const box = () => h.container.querySelector('[data-promptbox="chooseCards"]') as HTMLElement
  return { h, ids, box }
}

describe('Forgotten Tomb picker', () => {
  it('greys out the non-minions; clicking one selects nothing; a minion can be discarded', () => {
    const { h, ids, box } = tomb(['Lightning Bolt', 'Bone Jumble', 'Ice Lance', 'Stygian Archers', 'Lightning Bolt'])
    const cards = [...box().querySelectorAll('[data-choice]')] as HTMLElement[]
    expect(cards.length).toBe(5)
    expect(cards.map((c) => c.classList.contains('unpickable'))).toEqual([true, false, true, false, true])
    h.click(cards[0])
    expect(cards[0].classList.contains('selected'), 'a non-minion cannot be selected').toBe(false)
    h.click(cards[1])
    h.click(box().querySelector('[data-confirm="1"]') as HTMLElement)
    expect(h.state.players[0].cemetery).toContain(ids[1])
  })

  it('no minion: the cards are shown, no Confirm, a Close button ends it', () => {
    const { h, ids, box } = tomb(['Lightning Bolt', 'Ice Lance', 'Lightning Bolt', 'Ice Lance', 'Lightning Bolt'])
    expect(box(), 'the window still opens').toBeTruthy()
    expect(box().querySelectorAll('[data-choice].unpickable').length).toBe(5)
    expect(box().querySelector('[data-confirm="1"]'), 'nothing to confirm').toBeNull()
    const close = box().querySelector('[data-skip="1"]') as HTMLElement
    expect(close.textContent).toBe('Close')
    h.click(close)
    expect(h.state.prompts.length).toBe(0)
    expect(h.state.players[0].spellbook.slice(-5)).toEqual(ids)
  })
})
