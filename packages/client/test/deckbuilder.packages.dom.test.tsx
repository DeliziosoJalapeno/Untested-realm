// 📦 Packages in the deck builder: packages built for the deck's avatar come first, opening one shows what it
// adds card by card, Add puts the cards in the deck (unsaved), and Undo puts the deck back.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import DeckBuilder from '../src/components/DeckBuilder'

const existing: any = { id: 'deck-1', name: 'Tempo Int', avatar: 'Interrogator', spellbook: { 'Sissi Marksmen': 3, 'Riptide': 3, 'Wild Fanatic': 2 }, atlas: { Lighthouse: 3 } }
const saved: any[] = []
vi.mock('../src/App', () => ({
  loadDecks: () => [structuredClone(existing)],
  saveDeck: (d: any) => { saved.push(d); return d },
  deleteDeckById: vi.fn(),
  newDeckId: () => 'new-id',
}))

afterEach(() => { cleanup(); saved.length = 0 })

const rowText = () => [...document.querySelectorAll('.db-deck .db-row span:first-child')].map((e) => e.textContent)

describe('📦 Packages', () => {
  it("lists the avatar's packages first, flags new elements, and shows what a package adds", () => {
    render(<DeckBuilder onBack={vi.fn()} />)
    fireEvent.click(document.querySelector('[data-pkg-open]')!)
    const ids = [...document.querySelectorAll('[data-pkg]')].map((e) => e.getAttribute('data-pkg'))
    expect(ids.length).toBeGreaterThan(20)
    const firstOther = ids.findIndex((id) => !document.querySelector(`[data-pkg="${id}"] .db-pkg-badge.avatar`))
    expect(firstOther, 'some packages are marked for Interrogator').toBeGreaterThan(0)
    expect(ids.slice(firstOther).every((id) => !document.querySelector(`[data-pkg="${id}"] .db-pkg-badge.avatar`)), 'all avatar packages come first').toBe(true)
    expect(document.querySelector('[data-pkg="fire-splash"] .db-pkg-badge.new'), 'the deck already plays Fire (Wild Fanatic)').toBeNull()
    expect(document.querySelector('[data-pkg="earth-flow"] .db-pkg-badge.new')!.textContent).toContain('Earth')

    fireEvent.click(document.querySelector('[data-pkg-toggle="fire-splash"]')!)
    const body = document.querySelector('[data-pkg-body="fire-splash"]')!
    expect(body.querySelector('[data-pkg-card="Wild Fanatic"]')!.textContent).toContain('2 → 4')
    expect(body.querySelector('[data-pkg-card="War Horse"]')!.textContent).toContain('+3')
    expect(body.querySelector('[data-pkg-add]')!.textContent).toBe('Add 11 cards to Tempo Int')
  })

  it('adds the package to the deck without saving, and Undo puts it back', () => {
    render(<DeckBuilder onBack={vi.fn()} />)
    fireEvent.click(document.querySelector('[data-pkg-open]')!)
    fireEvent.click(document.querySelector('[data-pkg-toggle="fire-splash"]')!)
    fireEvent.click(document.querySelector('[data-pkg-add="fire-splash"]')!)
    expect(rowText()).toEqual(expect.arrayContaining(['4× Wild Fanatic', '3× War Horse', '3× Vile Imp', '3× Quarrelsome Kobolds', '3× Sissi Marksmen']))
    expect(document.querySelector('[data-pkg-msg]')!.textContent).toMatch(/Added Fire splash: one-Fire hitters: 11 cards/)
    expect(document.querySelector('[data-pkg-add="fire-splash"]')!.textContent).toBe('Already in this deck')
    expect(saved).toHaveLength(0)
    fireEvent.click(document.querySelector('[data-pkg-undo]')!)
    expect(rowText()).not.toContain('3× War Horse')
    expect(rowText()).toContain('2× Wild Fanatic')
    expect(document.querySelector('[data-pkg-msg]')).toBeNull()
  })
})
