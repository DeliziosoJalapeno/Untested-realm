import { describe, expect, it } from 'vitest'
import { featuredDecks } from '../../shared/src/cards/featuredDecks'
import { DEFAULT_CONFIG } from '../src/config'
import { emptyStore, upsert } from '../src/store'
import { buildSnapshot, placementPoints, recentCutoff, sizeFactor } from '../src/analysis/meta'
import { archetypeKey, classifyDeck, clusterVariants, setArchetypeRules } from '../src/analysis/archetypes'
import { buildMatrix, matchupEvidence, fieldEV } from '../src/analysis/matchups'
import { cardRoles, deckElements } from '../src/cards'
import { log5, shrinkRate, wilson } from '../src/util/stats'
import { buildReport } from '../src/report/build'
import { renderMarkdown } from '../src/report/markdown'
import { renderHtml } from '../src/report/html'
import type { DeckList, MetaEntry, MetaEvent, MetaMatch } from '../src/types'

const deck = (name: string): DeckList => {
  const d = featuredDecks.find((x) => x.name === name)
  if (!d) throw new Error(`no featured deck ${name}: ${featuredDecks.map((x) => x.name).join(', ')}`)
  return structuredClone(d)
}
const NECRO = deck('Fire Necromancer'), ARCHI = deck('Earth Archimago')
const cfg = { ...DEFAULT_CONFIG, candidates: [] }

function fixtureStore() {
  const s = emptyStore()
  const events: MetaEvent[] = [], entries: MetaEntry[] = [], matches: MetaMatch[] = []
  const days = ['2026-11-20', '2026-11-10', '2026-10-01', '2026-09-01']
  days.forEach((date, i) => {
    const id = `t:e${i}`
    events.push({ id, source: 't', name: `Event ${i}`, date, tier: i === 0 ? 'premier' : 'regional', format: 'constructed', players: 32 })
    // necro wins recent events, archimago wins old ones
    const recentNecro = i < 2
    entries.push({ id: `${id}#1`, eventId: id, player: 'p1', placement: 1, deck: recentNecro ? NECRO : ARCHI })
    entries.push({ id: `${id}#2`, eventId: id, player: 'p2', placement: 2, deck: recentNecro ? ARCHI : NECRO })
    entries.push({ id: `${id}#3`, eventId: id, player: 'p3', placement: 3, deck: recentNecro ? NECRO : ARCHI })
    matches.push({ id: `${id}~m`, eventId: id, a: `${id}#1`, b: `${id}#2`, result: 'A', kind: 'tournament' })
  })
  upsert(s, { events, entries, matches })
  return s
}

describe('stats', () => {
  it('shrinks, bounds and combines rates', () => {
    expect(shrinkRate(3, 3, 0.5, 10)).toBeCloseTo(8 / 13)
    const [lo, hi] = wilson(5, 10)
    expect(lo).toBeLessThan(0.5); expect(hi).toBeGreaterThan(0.5)
    expect(log5(0.6, 0.6)).toBeCloseTo(0.5)
    expect(log5(0.6, 0.4)).toBeGreaterThan(0.6)
  })
  it('weights placements and event sizes sensibly', () => {
    expect(placementPoints(1)).toBeGreaterThan(placementPoints(2))
    expect(placementPoints(7)).toBe(2)
    expect(sizeFactor(128)).toBeGreaterThan(sizeFactor(8))
    expect(sizeFactor(4)).toBeGreaterThanOrEqual(0.35)
  })
})

describe('cards and archetypes', () => {
  it('reads element identity from the spellbook', () => {
    expect(deckElements(NECRO)).toEqual(['fire'])
    expect(deckElements(ARCHI)[0]).toBe('earth')
  })
  it('counts only board-affecting artifacts as threats', () => {
    expect(cardRoles('Ring of Morrigan').has('artifact')).toBe(true)
    expect(cardRoles('Toolbox').has('artifact')).toBe(false)
    expect(cardRoles('Ruby Core').has('artifact')).toBe(false)
    expect(cardRoles('Torshammar Trinket').has('artifact')).toBe(false)
  })
  it('anchors the recent window on the newest result, not today', () => {
    expect(recentCutoff(['2026-09-01', '2026-10-25'], '2026-11-30', 30)).toBe('2026-09-25')
    expect(recentCutoff([], '2026-11-30', 30)).toBe('2026-10-31')
  })
  it('assigns threat and answer roles', () => {
    expect(cardRoles('Ring of Morrigan').has('artifact')).toBe(true)
    expect(cardRoles('Disenchant').has('art_removal')).toBe(true)
    expect(cardRoles('Disenchant').has('aura_removal')).toBe(true)
  })
  it('keys archetypes the way PSO keys colour combinations', () => {
    expect(archetypeKey('Necromancer', ['fire'])).toBe('Necromancer|fire')
    expect(archetypeKey('Geomancer', ['fire', 'earth'])).toBe('Geomancer|earth+fire')
    expect(classifyDeck(NECRO).name).toBe('Fire Necromancer')
  })
  it('lets named rules and overrides win', () => {
    setArchetypeRules([{ name: 'Harpy Necro', avatar: 'Necromancer', requires: ['Clamor of Harpies'] }])
    expect(classifyDeck(NECRO).name).toBe('Harpy Necro')
    expect(classifyDeck(NECRO, 'Team Brew').key).toBe('named:Team Brew')
    setArchetypeRules([])
  })
  it('clusters variants', () => {
    const es = [NECRO, NECRO, ARCHI, ARCHI].map((d, i) => ({ id: `x${i}`, eventId: 'e', player: 'p', deck: d }))
    expect(clusterVariants(es)).toHaveLength(2)
  })
})

describe('snapshot, matchups and report', () => {
  const store = fixtureStore()
  const snap = buildSnapshot(store, cfg, '2026-11-30')
  it('weights recent and premier results more and sees momentum', () => {
    const necro = snap.archetypes.find((a) => a.key === 'Necromancer|fire')!
    const archi = snap.archetypes.find((a) => a.avatar === 'Archimago' && a.entries)!
    expect(necro.topShare).toBeGreaterThan(archi.topShare)
    expect(necro.momentum).toBeGreaterThan(0)
    expect(necro.wins).toBe(2)
    expect(snap.archetypes.reduce((s, a) => s + a.projected, 0)).toBeCloseTo(1)
  })
  it('shrinks thin matchup evidence toward log5', () => {
    const ev = matchupEvidence(store, snap, cfg)
    const M = buildMatrix(snap.archetypes, ev)
    const necro = snap.archetypes.find((a) => a.key === 'Necromancer|fire')!
    const archi = snap.archetypes.find((a) => a.avatar === 'Archimago' && a.entries)!
    const cell = M.get(necro.key)!.get(archi.key)!
    expect(cell.n).toBe(4)
    expect(cell.observed).toBe(0.5) // 2–2 in the finals
    expect(cell.p + M.get(archi.key)!.get(necro.key)!.p).toBeCloseTo(1, 1)
    const evs = fieldEV(snap.archetypes, M)
    expect(evs.length).toBeGreaterThan(1)
    expect(evs[0].ev).toBeGreaterThan(0.3)
  })
  it('builds a complete report and renders it', () => {
    const r = buildReport(store, { ...cfg, candidates: [{ name: 'Our Necro', deck: NECRO }] }, '2026-11-30')
    expect(r.totals.decks).toBe(12)
    expect(r.prep[0].archetype).toBe('Fire Necromancer')
    expect(r.prep[0].testing.length).toBeGreaterThan(0)
    expect(r.axes).toHaveLength(8)
    const kinds = new Map<string, number>()
    for (const h of r.holes) kinds.set(h.kind, (kinds.get(h.kind) ?? 0) + 1)
    expect(kinds.get('rising-tech') ?? 0).toBeLessThanOrEqual(4)
    const md = renderMarkdown(r)
    expect(md).toContain('## Projected field')
    expect(md).toContain('Fire Necromancer')
    const html = renderHtml(r)
    expect(html).toContain('<title>Meta Lab 2026-11-30</title>')
    expect(html).not.toContain('undefined')
  })
  it('ignores events outside the window and testing events in presence', () => {
    const s = fixtureStore()
    upsert(s, { events: [{ id: 'old', source: 't', name: 'Old', date: '2025-01-01', tier: 'premier', format: 'constructed' }, { id: 'lab', source: 't', name: 'Lab', date: '2026-11-29', tier: 'testing', format: 'constructed' }],
      entries: [{ id: 'old#1', eventId: 'old', player: 'x', placement: 1, deck: ARCHI }, { id: 'lab#1', eventId: 'lab', player: 'x', deck: ARCHI }] })
    expect(buildSnapshot(s, cfg, '2026-11-30').weighted).toHaveLength(12)
  })
})
