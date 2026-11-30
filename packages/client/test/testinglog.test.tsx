// Meta Lab → Testing: the testing log (merge, stats, CSV, automatic logging) and its tab.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, fireEvent, screen, cleanup, waitFor, within } from '@testing-library/react'
import { featuredDecks } from '@sorcery/shared'
import TestingLogTab from '../src/components/TestingLogTab'
import { addGame, autoLogBotGame, loadLog, mergeLogs, matrix, toCsv, liveGames, deleteGame, setAutoLog, wilson, blended, type TestGame } from '../src/testingLog'
import type { MetaReport } from '../src/metaReport'

vi.mock('../src/auth', () => ({ isSignedIn: () => false, getToken: () => null, isAdminUser: () => false }))

const g = (id: string, updatedAt: number, extra: Partial<TestGame> = {}): TestGame => ({
  id, at: 1764500000000 + updatedAt, updatedAt, myDeck: 'Fire Necromancer', myArchetype: 'Fire Necromancer', oppArchetype: 'Earth/Fire Archimago', result: 'W', venue: 'paper', ...extra,
})

beforeEach(() => { localStorage.clear(); setAutoLog(true) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function stubClassify() {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/meta/classify') {
      const { decks } = JSON.parse(String(init?.body)) as { decks: { avatar: string }[] }
      return new Response(JSON.stringify({ archetypes: decks.map((d) => ({ archetype: d.avatar === 'Necromancer' ? 'Fire Necromancer' : `Earth/Fire ${d.avatar}`, elements: [] })) }), { status: 200 })
    }
    if (url === '/api/meta/evaluate') return new Response(JSON.stringify({ name: 'x', archetype: 'Fire Necromancer', elements: ['fire'], inField: null, ev: 0.557, evidence: 0, testing: [{ opponent: 'Earth/Fire Archimago', share: 0.1, p: 0.63, n: 0, real: 0, hours: 4, why: '' }], exposure: [], suggestions: [], warnings: [] }), { status: 200 })
    return new Response('{}', { status: 404 })
  }))
}

describe('testing log', () => {
  it('merges copies by id, newest edit wins, deletions stick', () => {
    const a = { games: [g('g1', 1), g('g2', 5, { result: 'L' })] }
    const b = { games: [g('g2', 3), g('g3', 2), g('g1', 9, { deleted: true })] }
    const m = mergeLogs(a, b)
    expect(m.games.map((x) => x.id).sort()).toEqual(['g1', 'g2', 'g3'])
    expect(m.games.find((x) => x.id === 'g2')!.result).toBe('L')
    expect(liveGames(m).map((x) => x.id).sort()).toEqual(['g2', 'g3'])
  })

  it('builds with × against records, intervals, blends and CSV', () => {
    const games = [g('g1', 1), g('g2', 2, { result: 'L' }), g('g3', 3, { oppArchetype: 'Fire Pathfinder', notes: 'mull to 6, "close"' })]
    const r = matrix(games).get('Fire Necromancer')!.get('Earth/Fire Archimago')!
    expect(r).toEqual({ w: 1, l: 1, d: 0, n: 2 })
    expect(wilson(r)![0]).toBeLessThan(0.5)
    expect(blended(r, 0.63)).toBeCloseTo((0.63 * 6 + 1) / 8)
    const csv = toCsv(games)
    expect(csv.split('\n')[0]).toBe('date,my_deck,my_archetype,opponent_archetype,opponent_deck,result,on_play,venue,notes,void')
    expect(csv).toContain('"mull to 6, ""close"""')
  })

  it('logs a game against the computer automatically, unless turned off', async () => {
    stubClassify()
    const me = featuredDecks.find((d) => d.avatar === 'Necromancer')!, bot = featuredDecks.find((d) => d.avatar === 'Archimago')!
    await autoLogBotGame(me, bot, 0, 1, 'fast')
    const [game] = loadLog().games
    expect(game).toMatchObject({ myArchetype: 'Fire Necromancer', oppArchetype: 'Earth/Fire Archimago', result: 'W', onPlay: false, venue: 'realmforge-bot', auto: true })
    setAutoLog(false)
    expect(await autoLogBotGame(me, bot, 1, 0)).toBeNull()
    expect(loadLog().games).toHaveLength(1)
  })
})

const REPORT = {
  matrix: { names: ['Fire Necromancer', 'Earth/Fire Archimago'], p: [[0.5, 0.63], [0.37, 0.5]], n: [[0, 0], [0, 0]], real: [[0, 0], [0, 0]], keys: [] },
  archetypes: [
    { name: 'Fire Necromancer', projected: 0.14, entries: 17 },
    { name: 'Earth/Fire Archimago', projected: 0.1, entries: 18 },
  ],
} as unknown as MetaReport
const options = featuredDecks.map((d, i) => ({ id: `f${i}`, label: d.name, group: 'Featured decks', deck: d }))

describe('Testing tab', () => {
  it('sets up the suggested focus decks and shows the plan', async () => {
    stubClassify()
    render(<TestingLogTab r={REPORT} options={options} />)
    expect(screen.getByText('Choose your focus decks')).toBeTruthy()
    expect((screen.getByLabelText('Primary') as HTMLSelectElement).value).toBe('Fire Necromancer')
    fireEvent.click(screen.getByRole('button', { name: 'Save focus decks' }))
    expect(await screen.findByText('Your preparation plan')).toBeTruthy()
    expect(loadLog().focus!.map((f) => f.role)).toEqual(['primary', 'secondary', 'experiment'])
    await waitFor(() => expect(screen.getAllByText('55.7%').length).toBeGreaterThan(0))
  })

  it('logs a game by hand, and shows it in records and history; delete removes it', async () => {
    stubClassify()
    render(<TestingLogTab r={REPORT} options={options} />)
    fireEvent.change(screen.getByLabelText('My deck'), { target: { value: 'Fire Necromancer' } })
    fireEvent.change(screen.getByLabelText('Against'), { target: { value: 'Earth/Fire Archimago' } })
    fireEvent.click(screen.getByRole('button', { name: 'Loss' }))
    fireEvent.click(screen.getByRole('button', { name: 'Log game' }))
    expect(await screen.findByText(/Logged: Fire Necromancer lost to Earth\/Fire Archimago/)).toBeTruthy()
    expect(screen.getByText('Tested with × against')).toBeTruthy()
    const history = screen.getByText('Game history').closest('section')!
    expect(within(history).getByText('Loss')).toBeTruthy()
    fireEvent.click(within(history).getByTitle('Delete this game'))
    await waitFor(() => expect(within(screen.getByText('Game history').closest('section')!).queryByText('Loss')).toBeNull())
    expect(liveGames(loadLog())).toHaveLength(0)
  })

  it('voids a game: it stays in the history, marked, but leaves the records; Restore brings it back', async () => {
    stubClassify()
    render(<TestingLogTab r={REPORT} options={options} />)
    addGame({ at: Date.now(), myDeck: 'Bone Tide', myArchetype: 'Air/Water Necromancer', oppArchetype: 'Fire Necromancer', result: 'L', venue: 'realmforge-bot', auto: true })
    const section = () => screen.getByText('Game history').closest('section')!
    await waitFor(() => expect(within(section()).getByText('Bone Tide')).toBeTruthy())
    expect(screen.getByText('Tested with × against')).toBeTruthy()
    fireEvent.click(within(section()).getByRole('button', { name: 'Void' }))
    fireEvent.change(within(section()).getByLabelText('Why void this game'), { target: { value: 'Engine bug' } })
    await waitFor(() => expect(within(section()).getByText(/Voided: Engine bug/)).toBeTruthy())
    expect(screen.queryByText('Tested with × against')).toBeNull() // no counted games left
    expect(screen.getByText(/0 games counted \(1 voided\)/)).toBeTruthy()
    expect(loadLog().games[0].void).toBe('Engine bug')
    fireEvent.click(within(section()).getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(screen.getByText('Tested with × against')).toBeTruthy())
    expect(loadLog().games[0].void).toBeUndefined()
  })

  it('reloads games added elsewhere in the app (the automatic log)', async () => {
    render(<TestingLogTab r={REPORT} options={options} />)
    addGame({ at: Date.now(), myDeck: 'Bone Tide', myArchetype: 'Air/Water Necromancer', oppArchetype: 'Fire Necromancer', result: 'W', venue: 'realmforge-bot', auto: true })
    await waitFor(() => expect(within(screen.getByText('Game history').closest('section')!).getByText('Bone Tide')).toBeTruthy())
    deleteGame(loadLog().games[0].id)
  })
})
