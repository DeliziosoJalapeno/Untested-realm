// The guide: on your turn, one line in the top bar says what you can do now, from what's true of the
// position; it steps aside when a prompt or targeting mode is asking you something.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { sweepBoardBase, inject as cinject } from './domaudit'
import { hotseatViewpoint } from '../src/App'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

describe('the guide', () => {
  it('says what you can do on your turn, and steps aside while you pick a target', () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    g.units[g.players[me].avatarUnitId].tapped = false
    g.players[me].mana = 3
    cinject(g, me, 'Firebolts')
    const h = new GameHarness(g).mount(); active = h
    const guide = () => h.container.querySelector('.topbar .guide')?.textContent ?? null
    expect(guide()).toMatch(/Click your Avatar to play or draw a site/)
    expect(guide()).toMatch(/You have 3 mana: click a card in your hand to cast it/)
    expect(guide()).toMatch(/then End turn/)
    // picking a card's target: the targeting banner speaks, the guide doesn't
    h.click(h.container.querySelector('[data-hand][data-card="Firebolts"]') as HTMLElement); h.rerender()
    expect(guide()).toBeNull()
  })

  it('with a tapped avatar and no mana it only offers moves and the end of the turn', () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    g.units[g.players[me].avatarUnitId].tapped = true
    g.players[me].mana = 0
    const h = new GameHarness(g).mount(); active = h
    const text = h.container.querySelector('.topbar .guide')?.textContent ?? ''
    expect(text).not.toMatch(/Avatar|mana/)
    expect(text).toMatch(/Click a unit to move or attack · then End turn/)
  })
})
