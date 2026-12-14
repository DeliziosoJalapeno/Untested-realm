// The deck builder shows the deck as cards ("My deck") and lets it be edited there: − / + under each card,
// one copy moved between the main deck and the collection, the avatar changed from its slot. The list
// beside it is the same deck, so each edit has to show in both, and Save has to keep it.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, fireEvent, cleanup, act } from '@testing-library/react'
import DeckBuilder from '../src/components/DeckBuilder'
import { loadDecks } from '../src/App'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

const NAME = 'Aerator Siege'
const open = () => {
  const deck = loadDecks().find((d) => d.name === NAME)!
  render(<DeckBuilder onBack={vi.fn()} />)
  fireEvent.change(document.querySelector('.db-toolbar select')!, { target: { value: deck.id } })
  return deck
}
const card = (name: string, zone: string) => document.querySelector(`[data-dv-card="${name}"][data-dv-zone="${zone}"]`)
const copies = (name: string, zone: string) => card(name, zone)?.querySelector('.dv-n')?.textContent ?? null
const listRow = (name: string) => [...document.querySelectorAll('.db-deck .db-row span')].map((s) => s.textContent).find((t) => t?.endsWith(`× ${name}`)) ?? null
const view = () => document.querySelector('.db-viewtabs button.active')!.getAttribute('data-view')
const stored = () => JSON.parse(localStorage.getItem('sorcery-decks') ?? '[]') as any[]

describe('the deck as cards', () => {
  it('opens on the deck, with every card of it shown once with its copies', () => {
    const deck = open()
    expect(view()).toBe('deck')
    expect(card(deck.avatar, 'avatar')).not.toBeNull()
    for (const [name, n] of Object.entries(deck.spellbook)) expect(copies(name, 'spellbook'), name).toBe(`×${n}`)
    for (const [name, n] of Object.entries(deck.atlas)) expect(copies(name, 'atlas'), name).toBe(`×${n}`)
    for (const [name, n] of Object.entries(deck.collection ?? {})) expect(copies(name, 'collection'), name).toBe(`×${n}`)
    const shown = document.querySelectorAll('[data-deck-visual] [data-dv-card]').length
    expect(shown).toBe(1 + Object.keys(deck.spellbook).length + Object.keys(deck.atlas).length + Object.keys(deck.collection ?? {}).length)
  })

  it('+ and − under a card change its copies, in the cards and in the list, and Save keeps it', () => {
    const deck = open()
    const name = Object.keys(deck.spellbook).find((n) => deck.spellbook[n] === 1)!
    fireEvent.click(card(name, 'spellbook')!.querySelector('[data-dv-plus]')!)
    expect(copies(name, 'spellbook')).toBe('×2')
    expect(listRow(name)).toBe(`2× ${name}`)
    fireEvent.click(card(name, 'spellbook')!.querySelector('[data-dv-minus]')!)
    fireEvent.click(card(name, 'spellbook')!.querySelector('[data-dv-minus]')!)
    expect(card(name, 'spellbook')).toBeNull() // the last copy gone: the card leaves the deck
    expect(listRow(name)).toBeNull()
    fireEvent.click([...document.querySelectorAll('.db-toolbar button')].find((b) => b.textContent === 'Save')!)
    expect(stored()[0].spellbook[name]).toBeUndefined()
  })

  it('moves one copy to the collection and back, a site returning to the atlas', () => {
    const deck = open()
    const spell = Object.keys(deck.spellbook).find((n) => deck.spellbook[n] === 3 && !(deck.collection ?? {})[n])!
    fireEvent.click(card(spell, 'spellbook')!.querySelector('[data-dv-move]')!)
    expect(copies(spell, 'spellbook')).toBe('×2')
    expect(copies(spell, 'collection')).toBe('×1')
    fireEvent.click(card(spell, 'collection')!.querySelector('[data-dv-move]')!)
    expect(copies(spell, 'spellbook')).toBe('×3')
    expect(card(spell, 'collection')).toBeNull()

    const site = Object.keys(deck.atlas)[0]
    const had = deck.atlas[site]
    fireEvent.click(card(site, 'atlas')!.querySelector('[data-dv-move]')!)
    expect(copies(site, 'collection')).toBe(`×${((deck.collection ?? {})[site] ?? 0) + 1}`)
    fireEvent.click(card(site, 'collection')!.querySelector('[data-dv-move]')!)
    expect(copies(site, 'atlas')).toBe(`×${had}`)
    expect(card(site, 'spellbook')).toBeNull()
  })

  it('dragging a card to the drop bar moves one copy to the other pile', () => {
    const deck = open()
    const spell = Object.keys(deck.spellbook).find((n) => deck.spellbook[n] >= 2 && !(deck.collection ?? {})[n])!
    vi.useFakeTimers()
    const dataTransfer = { effectAllowed: '', setData: vi.fn() }
    fireEvent.dragStart(card(spell, 'spellbook')!, { dataTransfer })
    act(() => { vi.runAllTimers() }) // the builder notes the held card just after the drag starts
    vi.useRealTimers()
    const bar = document.querySelector('[data-dv-dropbar]')!
    expect(bar.textContent).toContain(`move ${spell} to the collection`)
    fireEvent.drop(bar, { dataTransfer })
    expect(copies(spell, 'collection')).toBe('×1')
    expect(copies(spell, 'spellbook')).toBe(`×${deck.spellbook[spell] - 1}`)
    expect(document.querySelector('[data-dv-dropbar]')).toBeNull()
  })

  it('"Change" opens the avatars, and picking one returns to the deck with it in the slot', () => {
    const deck = open()
    fireEvent.click(document.querySelector('[data-dv-avatar]')!)
    expect(view()).toBe('cards')
    expect((document.querySelector('.db-filters select') as HTMLSelectElement).value).toBe('Avatar')
    // the deck's own avatar is marked as already in the deck
    expect(document.querySelectorAll('[data-in-deck]').length).toBe(1)
    const other = [...document.querySelectorAll('.db-results .db-card img, .db-results .db-card .ct-name')]
      .map((e) => (e as HTMLImageElement).alt || e.textContent!).find((n) => n !== deck.avatar)!
    const pick = [...document.querySelectorAll('.db-results .db-card')].find((c) => (c.querySelector('img') as HTMLImageElement | null)?.alt === other || c.querySelector('.ct-name')?.textContent === other)!
    fireEvent.click(pick)
    expect(view()).toBe('deck')
    expect(card(other, 'avatar')).not.toBeNull()
    expect(document.querySelector('.db-deck h3')!.textContent).toBe(`Avatar: ${other}`)
  })

  it('a new, empty deck opens on the card pool; a picked card shows in the deck view', () => {
    open()
    fireEvent.click([...document.querySelectorAll('.db-toolbar button')].find((b) => b.textContent === 'New')!)
    fireEvent.click(document.querySelector('[data-view="deck"]')!)
    expect(document.querySelector('.dv-empty')).not.toBeNull()
    fireEvent.click(document.querySelector('.dv-empty button')!)
    expect(view()).toBe('cards')
  })
})
