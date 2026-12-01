import { afterEach, describe, expect, it, vi } from 'vitest'
import { freshness, stalenessWarnings } from '../src/report/build'
import { isPsoData, offerPso, psoArchetypes, psoCard, psoInfo, resetPso, type PsoData } from '../src/sources/pso'
import { MetaService } from '../src/service'
import bundled from '../../shared/src/cards/psoStats.json'

const base = bundled as unknown as PsoData
/** a release two weeks after the bundled one, whatever that is (PSO releases twice a month) */
const NEXT = new Date(Date.parse(base.releasedThrough) + 14 * 86400000).toISOString().slice(0, 10)
const newer = (through: string): PsoData => ({
  ...structuredClone(base), releasedThrough: through, totalGames: base.totalGames + 1000,
  cards: { ...base.cards, Firebolts: { n: 9999, impact: 7.7, opening: null, played: 50, share: 30 } },
  meta: { avatars: base.meta.avatars, combinations: [{ avatars: ['necromancer'], colors: ['fire'], share: 9.9, winRate: 70, games: 5000 }] },
})

afterEach(() => { resetPso(); vi.unstubAllGlobals() })

describe('staleness', () => {
  const cfg = { staleAfterDays: 21, psoStaleAfterDays: 21 }
  it('flags tournament data older than the threshold', () => {
    const f = freshness('2026-10-25', '2026-11-30', cfg)
    expect(f.daysSinceNewestEvent).toBe(36)
    expect(f.eventsStale).toBe(true)
    expect(f.stale).toBe(true)
    const w = stalenessWarnings(f)
    expect(w[0]).toContain('Oct 25, 2026 (36 days ago)')
  })
  it('stays quiet for recent data', () => {
    const f = freshness('2026-11-22', '2026-11-30', cfg)
    expect(f.eventsStale).toBe(false)
    expect(stalenessWarnings(f).filter((w) => w.startsWith('Stale tournament'))).toEqual([])
  })
  it('flags an old PSO release', () => {
    offerPso(newer('2026-10-01'), 'test') // older than the bundled one: ignored
    const f = freshness('2026-11-22', '2027-01-10', cfg)
    expect(f.psoStale).toBe(true)
    expect(stalenessWarnings(f).some((w) => w.startsWith('Stale online data'))).toBe(true)
  })
})

describe('PSO ingestion', () => {
  it('takes only a newer, well-formed release', () => {
    expect(isPsoData({ nope: 1 })).toBe(false)
    expect(offerPso({ releasedThrough: '2099-01-01' }, 'bad')).toBe(false)
    expect(offerPso(newer('2020-01-01'), 'old')).toBe(false)
    expect(offerPso(newer(NEXT), 'main')).toBe(true)
    expect(psoInfo()).toMatchObject({ releasedThrough: NEXT, from: 'main' })
    expect(psoCard('Firebolts')?.impact).toBe(7.7)
    expect(psoArchetypes().get('Necromancer|fire')?.winRate).toBe(70)
  })

  it('the service pulls main\'s copy, rebuilds the report, and honours 304', async () => {
    const calls: string[] = []
    let first = true
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
      calls.push(init?.headers?.['if-none-match'] ?? '')
      if (first) { first = false; return new Response(JSON.stringify(newer(NEXT)), { status: 200, headers: { etag: '"v2"' } }) }
      return new Response(null, { status: 304 })
    }))
    const svc = new MetaService({ sync: false, psoUrl: 'https://example.test/psoStats.json' })
    const before = JSON.parse(svc.current().json)
    expect(before.sources.find((s: { name: string }) => s.name === 'Play Sorcery Online').detail).toContain(base.releasedThrough)
    expect(await svc.ingestPso()).toBe(true)
    const after = JSON.parse(svc.current().json)
    expect(after.freshness.psoReleasedThrough).toBe(NEXT)
    expect(after.sources.find((s: { name: string }) => s.name === 'Play Sorcery Online').detail).toContain(NEXT)
    expect(svc.status().pso).toMatchObject({ releasedThrough: NEXT, from: 'Realmforge main branch', lastError: null })
    expect(await svc.ingestPso()).toBe(false)
    expect(calls).toContain('"v2"')
  })

  it('a failed check keeps the data in use and reports the error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })))
    const svc = new MetaService({ sync: false, psoUrl: 'https://example.test/psoStats.json' })
    expect(await svc.ingestPso()).toBe(false)
    expect(svc.status().pso).toMatchObject({ releasedThrough: base.releasedThrough, lastError: 'HTTP 503' })
  })
})
