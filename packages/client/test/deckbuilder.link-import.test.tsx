// 🔗 Add from sorcerytcg.com in the deck builder: paste a link, the deck is fetched and PREVIEWED (avatar,
// counts, problems) with a name box prefilled from sorcerytcg.com, and only "Add to my decks" saves it, under
// the name you typed. A name you already use is flagged. Sync of a linked deck still saves in place.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, fireEvent, screen, cleanup, waitFor } from '@testing-library/react'
import DeckBuilder from '../src/components/DeckBuilder' // loaded once here, not inside a test's 5s limit (vi.mock is hoisted above it)

const existing: any = { id: 'deck-1', name: 'Loaded Deck', avatar: 'Ironclad', spellbook: { 'Ice Lance': 2 }, atlas: { 'Great Wall': 3 } }
const saved: any[] = []
vi.mock('../src/App', () => ({
  loadDecks: () => [structuredClone(existing), ...saved],
  saveDeck: (d: any) => { saved.push(d); return d },
  deleteDeckById: vi.fn(),
  newDeckId: () => 'new-id',
}))

const remote = {
  name: 'Smoke Interrogator current list', avatar: 'Interrogator',
  spellbook: { 'Grapple Shot': 4, 'Lightning Bolt': 4 }, atlas: { 'Dark Tower': 1 }, collection: { 'Zap!': 1 },
}
const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ deck: remote }), { status: 200 }))

afterEach(() => { cleanup(); saved.length = 0; fetchMock.mockClear(); vi.unstubAllGlobals() })

async function openAndFetch(link = 'https://sorcerytcg.com/decks/cmsop4scu000c0ai56semj3yf') {
  vi.stubGlobal('fetch', fetchMock)
  render(<DeckBuilder onBack={vi.fn()} />)
  fireEvent.click(document.querySelector('[data-link-open]')!)
  fireEvent.change(document.querySelector('[data-link-url]')!, { target: { value: link } })
  fireEvent.click(document.querySelector('[data-link-fetch]')!)
  await waitFor(() => expect(document.querySelector('[data-link-preview]')).toBeTruthy())
}

describe('Add from sorcerytcg.com', () => {
  it('previews the deck with its name, and saves nothing until you add it', async () => {
    await openAndFetch()
    expect(fetchMock.mock.calls[0][0]).toContain('/import-deck?url=' + encodeURIComponent('https://sorcerytcg.com/decks/cmsop4scu000c0ai56semj3yf'))
    const preview = document.querySelector('[data-link-preview]')!.textContent!
    expect(preview).toContain('Interrogator')
    expect(preview).toContain('8 spells')
    expect((document.querySelector('[data-link-name]') as HTMLInputElement).value).toBe('Smoke Interrogator current list')
    expect(saved, 'nothing saved before "Add to my decks"').toHaveLength(0)
  })

  it('adds the deck under the name you give it, linked to its source', async () => {
    await openAndFetch()
    fireEvent.change(document.querySelector('[data-link-name]')!, { target: { value: 'Smoke Interrogator' } })
    fireEvent.click(document.querySelector('[data-link-add]')!)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ name: 'Smoke Interrogator', avatar: 'Interrogator', id: 'new-id', source: 'https://sorcerytcg.com/decks/cmsop4scu000c0ai56semj3yf' })
    expect(saved[0].spellbook).toEqual({ 'Grapple Shot': 4, 'Lightning Bolt': 4 })
    expect(document.querySelector('[data-link-msg]')!.textContent).toMatch(/Added "Smoke Interrogator"/)
    expect(document.querySelector('[data-link-preview]'), 'the preview closes').toBeNull()
  })

  it('flags a name you already use, and Cancel adds nothing', async () => {
    await openAndFetch()
    fireEvent.change(document.querySelector('[data-link-name]')!, { target: { value: 'loaded deck' } })
    expect(screen.getByText(/already have a deck with this name/)).toBeTruthy()
    fireEvent.click(screen.getByText('Cancel'))
    expect(saved).toHaveLength(0)
    expect(document.querySelector('[data-link-preview]')).toBeNull()
  })

  it('reports a deck that cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Deck not found — check the link and that the deck is public.' }), { status: 502 })))
      render(<DeckBuilder onBack={vi.fn()} />)
    fireEvent.click(document.querySelector('[data-link-open]')!)
    fireEvent.change(document.querySelector('[data-link-url]')!, { target: { value: 'https://sorcerytcg.com/decks/nope' } })
    fireEvent.click(document.querySelector('[data-link-fetch]')!)
    await waitFor(() => expect(document.querySelector('[data-link-msg]')?.textContent).toMatch(/Deck not found/))
    expect(saved).toHaveLength(0)
  })
})
