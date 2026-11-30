// Full screen on desktop: the ⛶ button in the top bar (and V, and the Menu's View group) asks the browser
// for full screen; the button follows the browser's own state, since Esc leaves full screen without it.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { act } from '@testing-library/react'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
let fsEl: Element | null = null
const request = vi.fn(async () => { fsEl = document.documentElement; document.dispatchEvent(new Event('fullscreenchange')) })
const exit = vi.fn(async () => { fsEl = null; document.dispatchEvent(new Event('fullscreenchange')) })

afterEach(() => { active?.unmount(); active = null; fsEl = null; request.mockClear(); exit.mockClear() })

function fakeFullscreenApi() {
  Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: request })
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit })
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl })
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true })
}

describe('full screen', () => {
  it('the top-bar button and V enter and leave full screen, and the button shows which', async () => {
    fakeFullscreenApi()
    const h = new GameHarness(sweepBoardBase() as any).mount(); active = h
    const btn = () => h.container.querySelector('[data-fullscreen]') as HTMLButtonElement
    expect(btn().getAttribute('aria-pressed')).toBe('false')
    await act(async () => { btn().click() })
    expect(request).toHaveBeenCalledTimes(1)
    expect(btn().getAttribute('aria-pressed')).toBe('true')
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true })) })
    expect(exit).toHaveBeenCalledTimes(1)
    expect(btn().getAttribute('aria-pressed')).toBe('false')
  })

  it("leaving with the browser's own Esc updates the button", async () => {
    fakeFullscreenApi()
    const h = new GameHarness(sweepBoardBase() as any).mount(); active = h
    await act(async () => { (h.container.querySelector('[data-fullscreen]') as HTMLButtonElement).click() })
    await act(async () => { fsEl = null; document.dispatchEvent(new Event('fullscreenchange')) })
    expect(h.container.querySelector('[data-fullscreen]')?.getAttribute('aria-pressed')).toBe('false')
  })
})
