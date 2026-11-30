// Slide: "Slide an ally or disabled enemy … Draw a spell." The draw isn't conditional on sliding, so the
// slide is optional: casting Slide offers a "skip" that casts it for the draw alone.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { inject as cinject, sweepBoardBase } from './domaudit'
import { hotseatViewpoint } from '../src/App'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

describe('Slide (DOM)', () => {
  it('can be cast without sliding anything, and still draws a spell', () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    cinject(g, me, 'Slide'); g.players[me].mana = 20
    const spells = g.players[me].spellbook.length
    const handBefore = g.players[me].hand.length
    const h = new GameHarness(g).mount(); active = h
    const root = h.container
    h.click(root.querySelector('[data-hand][data-card="Slide"]') as HTMLElement); h.rerender()
    const banner = root.querySelector('[data-modebanner="magic"]')
    expect(banner?.textContent, 'Slide asks for its (optional) unit').toMatch(/optional/)
    const skip = banner?.querySelector('[data-skip="1"]') as HTMLButtonElement | null
    expect(skip, 'a skip button is offered').toBeTruthy()
    h.click(skip!); h.rerender()
    expect(g.players[me].spellbook.length, 'a spell was drawn').toBe(spells - 1)
    expect(g.players[me].hand.length, 'Slide left the hand, the drawn spell joined it').toBe(handBefore)
    expect(h.drifts, 'no rejected clicks').toHaveLength(0)
  })
})
