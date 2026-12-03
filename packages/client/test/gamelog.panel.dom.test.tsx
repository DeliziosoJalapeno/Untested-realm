// By default the side column is all card preview: under it, a strip with the newest log lines and a button
// (or L) that opens the whole log large over the board, the two halves side by side. Esc, L or ✕ closes it;
// from there the log can be kept in the side column instead (remembered).
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { fireEvent, act } from '@testing-library/react'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import { hotseatViewpoint } from '../src/App'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
beforeEach(() => localStorage.removeItem('sorcery-log-place'))
afterEach(() => { active?.unmount(); active = null; localStorage.removeItem('sorcery-log-place') })

const key = (k: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })) })

function mount() {
  const g = sweepBoardBase() as any
  const me = hotseatViewpoint(g), opp = 1 - me
  g.players[me].name = 'You'; g.players[opp].name = 'Computer'
  g.log = [
    { turn: 1, player: null, msg: 'Both players may mulligan.' },
    { turn: 2, player: null, msg: '— Turn 2: You —' },
    { turn: 2, player: me, msg: 'You plays Rustic Village at (3,1).' },
    { turn: 3, player: null, msg: '— Turn 3: Computer —' },
    { turn: 3, player: opp, msg: 'Computer casts Wild Fanatic.' },
    { turn: 3, player: opp, msg: 'Wild Fanatic attacks Rustic Village!' },
    { turn: 3, player: null, msg: 'Rustic Village is struck for 2.' },
  ]
  const h = new GameHarness(g).mount(); active = h
  return h
}

describe('the log out of the side column (default)', () => {
  it('leaves the column to the card, with the newest lines in a strip', () => {
    const h = mount()
    expect(h.container.querySelector('.sidebar')!.className).toContain('log-panel')
    expect(h.container.querySelector('.sidebar [data-log-half]'), 'no split log in the column').toBeNull()
    expect(h.container.querySelector('[data-side-split]'), 'no divider').toBeNull()
    const strip = h.container.querySelector('[data-log-strip]')!
    const lines = [...strip.querySelectorAll('.logline .logtext')].map((l) => l.textContent)
    expect(lines).toEqual(['Computer casts Wild Fanatic.', 'Wild Fanatic attacks Rustic Village!', 'Rustic Village is struck for 2.'])
    expect(strip.textContent).toContain('Turn 3')
  })

  it('opens the whole log large (button or L), halves side by side, and closes with Esc, L or ✕', () => {
    const h = mount()
    fireEvent.click(h.container.querySelector('[data-log-strip] [data-log-open]')!)
    const drawer = h.container.querySelector('[data-log-drawer]')!
    expect(drawer.querySelector('.logwrap')!.className).toContain('wide')
    const halves = [...drawer.querySelectorAll('[data-log-half]')]
    expect(halves.map((x) => x.querySelector('.loghalf-title')!.textContent)).toEqual(['Computer', 'You'])
    expect(halves[1].textContent).toContain('You play Rustic Village')
    key('Escape')
    expect(h.container.querySelector('[data-log-drawer]')).toBeNull()
    key('l')
    expect(h.container.querySelector('[data-log-drawer]')).toBeTruthy()
    key('L')
    expect(h.container.querySelector('[data-log-drawer]')).toBeNull()
    key('l')
    fireEvent.click(h.container.querySelector('[data-log-close]')!)
    expect(h.container.querySelector('[data-log-drawer]')).toBeNull()
  })

  it('can keep the log in the side column instead, and remembers it', () => {
    const h = mount()
    key('l')
    fireEvent.click(h.container.querySelector('[data-log-place]')!)
    expect(localStorage.getItem('sorcery-log-place')).toBe('side')
    expect(h.container.querySelector('.sidebar')!.className).not.toContain('log-panel')
    expect(h.container.querySelectorAll('.sidebar [data-log-half]')).toHaveLength(2)
    expect(h.container.querySelector('.sidebar [data-log-open]')!.textContent, 'and it can still open large').toContain('Larger')
  })
})
