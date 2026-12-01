// The home screen's single menu: Play and Learn & practice open beside it; Decks, Collection, Meta Lab and
// Settings go straight to their screen. Play has three tabs (vs computer, online, hotseat), and the one you
// pick is remembered on this device; a room invite link opens on Online.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import Home from '../src/components/Home'

vi.mock('../src/auth', () => ({
  fetchRooms: () => Promise.resolve([]),
  fetchMyRooms: () => Promise.resolve([]),
  fetchMyBugs: () => Promise.resolve([]),
  register: vi.fn(), login: vi.fn(), logout: vi.fn(),
}))

afterEach(() => { cleanup(); localStorage.clear() })

function renderHome(extra: Record<string, unknown> = {}) {
  const fns = { onDecks: vi.fn(), onCollection: vi.fn(), onMetaLab: vi.fn(), onTutorial: vi.fn(), onPuzzles: vi.fn() }
  render(
    <Home username={null} onAuth={vi.fn()} onHotseat={vi.fn()} onOnline={vi.fn()} onSealed={vi.fn()} onVsBot={vi.fn()} onSealedSolo={vi.fn()}
      onScenarios={vi.fn()} onWatchReplay={vi.fn()} {...fns} {...(extra as any)} />,
  )
  return fns
}
const menu = (name: RegExp) => screen.getAllByRole('button').find((b) => b.classList.contains('home-mi') && name.test(b.textContent ?? ''))!
const onSection = () => document.querySelector('.home-sec.on')?.getAttribute('data-home-section')
const onPane = () => document.querySelector('.home-pane.on')?.getAttribute('data-home-pane')

describe('home menu', () => {
  it('opens Play by default on the vs computer tab, and Learn & practice beside the menu', () => {
    const fns = renderHome()
    expect(onSection()).toBe('play')
    expect(onPane()).toBe('computer')
    expect(menu(/^.?Play/).getAttribute('aria-current')).toBe('page')
    fireEvent.click(menu(/Learn & practice/))
    expect(onSection()).toBe('learn')
    fireEvent.click(screen.getByText('Learn to play'))
    expect(fns.onTutorial).toHaveBeenCalledTimes(1)
  })

  it('Decks, Collection and Meta Lab go straight to their screens', () => {
    const fns = renderHome()
    fireEvent.click(menu(/Decks/)); fireEvent.click(menu(/Collection & packs/)); fireEvent.click(menu(/Meta Lab/))
    expect(fns.onDecks).toHaveBeenCalledTimes(1)
    expect(fns.onCollection).toHaveBeenCalledTimes(1)
    expect(fns.onMetaLab).toHaveBeenCalledTimes(1)
    expect(onSection(), 'the open section stays as it was').toBe('play')
  })

  it('switches between the three ways to play and remembers the choice', () => {
    renderHome()
    fireEvent.click(document.querySelector('[data-home-tab="online"]')!)
    expect(onPane()).toBe('online')
    expect(document.querySelector('[data-home-tab="online"]')!.getAttribute('aria-selected')).toBe('true')
    cleanup()
    renderHome()
    expect(onPane(), 'remembered on this device').toBe('online')
    fireEvent.click(document.querySelector('[data-home-tab="hotseat"]')!)
    expect(onPane()).toBe('hotseat')
  })

  it('a room invite link opens on Online', () => {
    renderHome({ initialRoomCode: 'ABCD' })
    expect(onPane()).toBe('online')
    expect(document.querySelector('[data-room-invite="ABCD"]')).toBeTruthy()
  })
})
