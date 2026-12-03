// Desktop sidebar: the card preview and the game log share its height (45% / 55% by default), so a big
// card can't squeeze the log. Dragging the divider changes the share (25-75%, remembered); double-click
// resets it. Phones have no divider (their log is its own panel).
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { fireEvent, act } from '@testing-library/react'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import { youGrammar } from '../src/components/Game'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
beforeEach(() => { localStorage.removeItem('sorcery-preview-split'); localStorage.setItem('sorcery-log-place', 'side') }) // the log kept in the side column
afterEach(() => localStorage.removeItem('sorcery-log-place'))
afterEach(() => { active?.unmount(); active = null })

// jsdom's PointerEvent has no coordinates: a MouseEvent of the same type carries clientY
const move = (y: number) => act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientY: y })) })
const share = (h: GameHarness) => (h.container.querySelector('.sidebar') as HTMLElement).style.getPropertyValue('--preview-h')

describe('the sidebar split', () => {
  it('gives the card 45% by default; dragging the divider changes it within 25-75%, and it is remembered', () => {
    const h = new GameHarness(sweepBoardBase() as any).mount(); active = h
    expect(share(h)).toBe('45%')
    const side = h.container.querySelector('.sidebar') as HTMLElement
    side.getBoundingClientRect = () => ({ top: 0, height: 1000, left: 0, width: 300, right: 300, bottom: 1000, x: 0, y: 0, toJSON() {} })
    const split = h.container.querySelector('[data-side-split]')!
    fireEvent.pointerDown(split, { clientY: 450 })
    move(300)
    expect(share(h)).toBe('30%')
    move(950)
    expect(share(h), 'capped at 75%').toBe('75%')
    act(() => { window.dispatchEvent(new MouseEvent('pointerup')) })
    expect(localStorage.getItem('sorcery-preview-split')).toBe('75')
    h.unmount()
    const again = new GameHarness(sweepBoardBase() as any).mount(); active = again
    expect(share(again), 'remembered').toBe('75%')
    fireEvent.doubleClick(again.container.querySelector('[data-side-split]')!)
    expect(share(again), 'double-click resets').toBe('45%')
    expect(localStorage.getItem('sorcery-preview-split')).toBeNull()
  })

  it('reads "You mill 2 from your spellbook"', () => {
    expect(youGrammar('You mills 2 from their spellbook.')).toBe('You mill 2 from your spellbook.')
  })
})
