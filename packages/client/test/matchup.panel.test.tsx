// Meta Lab in the game: the matchup panel (archetypes, Meta Lab's estimate, your record, key cards) and
// the game-over entry (the logged result, a note, Void).
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import { featuredDecks } from '@sorcery/shared'
import { MatchupPanel, PostGameLog } from '../src/components/MatchupPanel'
import { addGame, loadLog, liveGames, setAutoLog } from '../src/testingLog'

vi.mock('../src/auth', () => ({ isSignedIn: () => false, getToken: () => null, isAdminUser: () => false }))

const necro = featuredDecks.find((d) => d.avatar === 'Necromancer')!
const archi = featuredDecks.find((d) => d.avatar === 'Archimago')!
const REPORT = {
  matrix: { names: ['Fire Necromancer', 'Earth/Fire Archimago'], p: [[0.5, 0.63], [0.37, 0.5]], n: [[0, 2.5], [2.5, 0]], real: [[0, 0], [0, 0]], keys: [] },
  archetypes: [{ name: 'Earth/Fire Archimago', core: [{ card: 'Common Sense', rate: 1, avg: 4 }, { card: 'Steppe', rate: 1, avg: 3 }, { card: 'Gift of the Wolf', rate: 1, avg: 4 }] }],
}

beforeEach(() => {
  localStorage.clear(); setAutoLog(true)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/meta/classify') {
      const { decks } = JSON.parse(String(init?.body)) as { decks: { avatar: string }[] }
      return new Response(JSON.stringify({ archetypes: decks.map((d) => ({ archetype: d.avatar === 'Necromancer' ? 'Fire Necromancer' : 'Earth/Fire Archimago', elements: [] })) }))
    }
    if (url === '/api/meta/report') return new Response(JSON.stringify(REPORT))
    return new Response('{}', { status: 404 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Meta Lab in the game', () => {
  it('shows the matchup: both archetypes, the estimate and its basis, your record, the cards to watch', async () => {
    addGame({ at: Date.now(), myDeck: necro.name, myArchetype: 'Fire Necromancer', oppArchetype: 'Earth/Fire Archimago', result: 'W', venue: 'paper' })
    render(<MatchupPanel mine={necro} theirs={archi} />)
    // collapsed to one line at first, so the game log keeps its room
    await waitFor(() => expect(document.querySelector('[data-mu-summary]')?.textContent).toBe('Fire Necromancer vs Earth/Fire Archimago · 63% · 1–0'))
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(localStorage.getItem('sorcery-matchup-open'), 'the choice is remembered').toBe('1')
    expect(await screen.findByText('Earth/Fire Archimago')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('63%')).toBeTruthy())
    expect(screen.getByText(/an estimate from overall strength/)).toBeTruthy()
    expect(screen.getByText('1–0')).toBeTruthy()
    expect(screen.getByText(/Common Sense, Gift of the Wolf/)).toBeTruthy() // sites (Steppe) left out
  })

  it('after the game: the logged result, a saved note, and Void', async () => {
    const started = Date.now() - 1000
    addGame({ at: Date.now(), myDeck: necro.name, myArchetype: 'Fire Necromancer', oppArchetype: 'Earth/Fire Archimago', result: 'L', venue: 'realmforge-bot', auto: true })
    render(<PostGameLog startedAt={started} />)
    expect(screen.getByText('Loss')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note on this game'), { target: { value: 'Flooded on sites' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(liveGames(loadLog())[0].notes).toBe('Flooded on sites')
    fireEvent.click(screen.getByRole('button', { name: "Don't count this game" }))
    await waitFor(() => expect(screen.getByText(/voided/)).toBeTruthy())
    expect(liveGames(loadLog())[0].void).toBe('Not a real test')
  })
})
