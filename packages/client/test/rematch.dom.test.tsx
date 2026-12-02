// The game-over screen offers ↻ Rematch for a game on this device (vs the computer, sealed practice,
// hotseat): the same decks and settings again. A session without a rematch (a lesson, a scenario) shows none.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

function over() {
  const g = sweepBoardBase() as any
  g.phase = 'over'; g.winner = 0
  return g
}

describe('Rematch', () => {
  it('is offered when the game is over, and starts it', () => {
    const h = new GameHarness(over())
    const onRematch = vi.fn()
    ;(h as any).session.onRematch = onRematch
    h.mount(); active = h
    const btn = h.container.querySelector('.gameover [data-rematch]') as HTMLButtonElement
    expect(btn?.textContent).toContain('Rematch')
    h.click(btn)
    expect(onRematch).toHaveBeenCalledTimes(1)
  })

  it('is not offered without a rematch to start', () => {
    const h = new GameHarness(over()).mount(); active = h
    expect(h.container.querySelector('.gameover')).toBeTruthy()
    expect(h.container.querySelector('[data-rematch]')).toBeNull()
  })
})
