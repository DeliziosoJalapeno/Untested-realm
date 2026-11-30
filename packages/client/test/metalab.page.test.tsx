// The Meta Lab page: loads the report from the server, shows the holes and the projected field, switches
// sub-tabs, and prices a chosen deck through /api/meta/evaluate.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, fireEvent, screen, cleanup, waitFor } from '@testing-library/react'
import MetaLabPage from '../src/components/MetaLabPage'
import type { MetaReport, MetaEvaluation } from '../src/metaReport'

vi.mock('../src/auth', () => ({ isAdminUser: () => false, getToken: () => null }))

const arch = (key: string, name: string, projected: number) => ({
  key, name, avatar: name.split(' ').pop()!, elements: ['fire'], entries: 4, events: 3, topShare: projected, pointsShare: projected, fieldShare: null,
  wins: 1, top4: 2, top8: 4, matchWinRate: null, pso: { share: 3, winRate: 60, games: 2000 }, momentum: 0.05, buzz: 0, projected, strength: 0.54,
  lastSeen: '2026-10-25', bestFinish: { placement: 1, event: 'Grand Contest', date: '2026-10-11' }, variants: [], core: [{ card: 'Firebolts', rate: 1, avg: 4 }], flex: [],
  sampleDeck: { url: 'https://sorcerycard.io/deck/x', player: 'Ana', event: 'Grand Contest', placement: 1 },
})

const REPORT: MetaReport = {
  generatedAt: '2026-11-30T00:00:00Z', asOf: '2026-11-30', target: { name: 'Next Pro Tour' }, window: { from: '2026-07-03', to: '2026-11-30' }, recentFrom: '2026-09-25',
  settings: { halfLifeDays: 28, windowDays: 150, tierWeights: {} },
  totals: { events: 2, decks: 8, players: 60, byTier: { premier: 2 }, withMatches: 0, articles: 0 },
  sources: [{ name: 'sorcerycard', detail: '2 events in window' }],
  archetypes: [arch('Necromancer|fire', 'Fire Necromancer', 0.6), arch('Pathfinder|fire', 'Fire Pathfinder', 0.4)],
  matrix: { keys: ['Necromancer|fire', 'Pathfinder|fire'], names: ['Fire Necromancer', 'Fire Pathfinder'], p: [[0.5, 0.6], [0.4, 0.5]], n: [[0, 5], [5, 0]], real: [[0, 0], [0, 0]] },
  ev: [{ key: 'Necromancer|fire', name: 'Fire Necromancer', ev: 0.56, evidence: 0, best: [], worst: [] }],
  axes: [{ threat: 'artifact', label: 'Artifacts that act on the board', threatShare: 0.4, answersPerDeck: 1.2, unprepared: 0.7, presenters: [] }],
  holes: [{ kind: 'soft-axis', severity: 0.7, title: 'The field is soft to artifacts', detail: 'Few answers to artifacts.', evidence: [], cards: [{ name: 'Disenchant', note: 'answer' }] }],
  cards: [{ card: 'Firebolts', type: 'Magic', adoption: 0.4, recent: 0.5, earlier: 0.2, delta: 0.3, avgCopies: 3, decks: 6, archetypes: [{ name: 'Fire Necromancer', rate: 1, lists: 4 }], psoImpact: 1.2 }],
  prep: [{ name: 'Fire Necromancer (top EV)', archetype: 'Fire Necromancer', ev: 0.56, evidence: 0, testing: [{ opponent: 'Fire Pathfinder', share: 0.4, p: 0.6, n: 5, real: 0, hours: 6, why: 'self-play only: confirm with real games' }], exposure: [], suggestions: [] }],
  events: [{ id: 'e1', name: 'Grand Contest', date: '2026-10-11', tier: 'premier', players: 40, decks: 8, url: 'https://sorcerycard.io/t', source: 'sorcerycard' }],
  articles: [],
  freshness: { newestEvent: '2026-10-25', daysSinceNewestEvent: 36, eventsStale: true, psoReleasedThrough: '2026-11-14', psoFrom: 'bundled snapshot', daysSincePso: 16, psoStale: false, stale: true },
  warnings: ['Stale tournament data: the newest result is from Oct 25, 2026 (36 days ago).'],
}
const EVAL: MetaEvaluation = {
  name: 'My Necro', archetype: 'Fire Necromancer', elements: ['fire'], inField: { projected: 0.6, lists: 4, wins: 1 }, ev: 0.56, evidence: 0,
  testing: [{ opponent: 'Fire Pathfinder', share: 0.4, p: 0.6, n: 5, real: 0, hours: 6, why: 'x' }], exposure: [],
  suggestions: [{ label: 'Artifacts that act on the board: 0 answers', cards: [{ name: 'Disenchant', note: 'answer' }] }], warnings: [],
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function stubFetch() {
  const calls: { url: string; body?: string }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body as string | undefined })
    const body = url.endsWith('/report') ? REPORT : url.endsWith('/status') ? { syncing: false, lastSync: '2026-11-30T10:00:00Z', syncEnabled: true } : url.endsWith('/evaluate') ? EVAL : {}
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }))
  return calls
}

const myDeck = { name: 'My Necro', avatar: 'Necromancer', spellbook: { Firebolts: 4 }, atlas: { 'Arid Desert': 4 } }

describe('Meta Lab page', () => {
  it('shows the holes and the projected field', async () => {
    stubFetch()
    render(<MetaLabPage onBack={vi.fn()} decks={[myDeck]} />)
    expect(await screen.findByText('The field is soft to artifacts')).toBeTruthy()
    expect(screen.getAllByText(/Fire Necromancer/).length).toBeGreaterThan(0)
    expect(screen.getByText('Disenchant')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('36 days ago')
    expect(screen.getByText(/was still rising/)).toBeTruthy()
    expect(screen.getByText(/PSO release through/)).toBeTruthy()
  })

  it('switches tabs and prices a deck', async () => {
    const calls = stubFetch()
    render(<MetaLabPage onBack={vi.fn()} decks={[myDeck]} />)
    await screen.findByText('The field is soft to artifacts')
    fireEvent.click(screen.getByRole('tab', { name: 'Matchups' }))
    expect(screen.getByText('Matchup matrix')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Prep' }))
    fireEvent.click(screen.getByRole('button', { name: 'Check deck' }))
    await waitFor(() => expect(screen.getByText(/plays as/)).toBeTruthy())
    const post = calls.find((c) => c.url === '/api/meta/evaluate')!
    expect(JSON.parse(post.body!).deck.avatar).toBe('Necromancer')
    expect(screen.getByText(/0 answers/)).toBeTruthy()
  })
})
