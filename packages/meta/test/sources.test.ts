import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { eventIdFromUrl, nameFromPrintingId, parseDeckPage, parseEventPage, parseListing } from '../src/sources/sorcerycard'
import { classifyTier } from '../src/sources/tiers'
import { importCsv, importJson, parseCsv, parseDeckText, parseRecord } from '../src/sources/manual'
import { extractMentions, parseFeed } from '../src/sources/articles'

const fx = (f: string) => readFileSync(resolve(import.meta.dirname, 'fixtures', f), 'utf8')

describe('sorcerycard.io', () => {
  it('reads the tournament listing', () => {
    const { tournaments, hasNext } = parseListing(fx('sc-listing.html'))
    expect(hasNext).toBe(true)
    expect(tournaments[0]).toMatchObject({ name: '2026 SCG CON Hartford', date: '2026-10-25', siteTier: 'Regional', players: 39, results: 8, country: 'United States' })
    expect(tournaments).toHaveLength(2)
  })
  it('reads an event results table', () => {
    const { rows } = parseEventPage(fx('sc-event.html'))
    expect(rows).toHaveLength(8)
    expect(rows[0]).toMatchObject({ placement: 1, player: 'Matt F', avatar: 'Archimago', elements: ['earth'] })
    expect(rows[1].deckUrl).toBe('https://sorcerycard.io/deck/necromancer-by-andrew-c-774')
  })
  it('reads a deck from the embedded JSON, sideboard included', () => {
    const d = parseDeckPage(fx('sc-deck.html'))!
    expect(d.avatar).toBe('Necromancer')
    expect(Object.values(d.spellbook).reduce((a, b) => a + b, 0)).toBe(60)
    expect(Object.values(d.atlas).reduce((a, b) => a + b, 0)).toBe(30)
    expect(d.spellbook['Màzuj Ifrit']).toBe(2)
    expect(d.collection).toMatchObject({ Detonate: 1, 'Mad Dash': 1, 'Flame Strike': 1 })
  })
  it('makes stable event ids and recovers names from printing ids', () => {
    expect(eventIdFromUrl('https://sorcerycard.io/tournaments/2026+Grand+Contest%252C+London/2026-10-04')).toBe('sorcerycard:2026-grand-contest-london-2026-10-04')
    expect(nameFromPrintingId('got-mazuj_ifrit-b-s')).toBe('mazuj ifrit')
  })
  it('tiers events by name before the site label', () => {
    expect(classifyTier('2026 Grand Contest, Montreal', 'Regional')).toBe('premier')
    expect(classifyTier('Pro Tour Something', 'Local')).toBe('premier')
    expect(classifyTier('Friday Night Sorcery', 'Local')).toBe('local')
    expect(classifyTier('Webcam Weekly', 'Online')).toBe('online')
  })
})

describe('manual imports', () => {
  it('parses text decklists with and without headers', () => {
    const { deck, unknown } = parseDeckText(`Avatar\nNecromancer\n\nSpellbook (6)\n4 Firebolts\n2x Vile Imp\nAtlas\n4 Arid Desert\nSideboard\n1 Detonate\nMaybeboard\n1 Jihad`)
    expect(deck.avatar).toBe('Necromancer')
    expect(deck.spellbook).toEqual({ Firebolts: 4, 'Vile Imp': 2 })
    expect(deck.atlas).toEqual({ 'Arid Desert': 4 })
    expect(deck.collection).toEqual({ Detonate: 1 })
    expect(unknown).toEqual([])
    const flat = parseDeckText('Necromancer\n3 Firebolts\nArid Desert x4\n1 Not A Real Card').deck
    expect(flat.avatar).toBe('Necromancer')
    expect(flat.atlas['Arid Desert']).toBe(4)
    expect(flat.spellbook['Not A Real Card']).toBe(1)
  })
  it('parses records and CSV', () => {
    expect(parseRecord('3-1')).toEqual({ wins: 3, losses: 1, draws: 0 })
    expect(parseRecord('2-1-1')).toEqual({ wins: 2, losses: 1, draws: 1 })
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n')).toEqual([{ a: 'x, y', b: 'he said "hi"' }])
  })
  it('imports a small local with pairings', () => {
    const imp = importJson({
      event: { name: 'Tuesday Constructed', date: '2026-11-24', tier: 'local', players: 3 },
      entries: [
        { player: 'Ana', placement: 1, record: '2-0', deck: 'Necromancer\n4 Firebolts' },
        { player: 'Ben', placement: 2, record: '1-1', deck: 'Archimago\n4 Rolling Boulder' },
        { player: 'Cy', placement: 3, record: '0-2', deck: 'https://sorcerytcg.com/decks/abcdefghijklmnopqrstuvwxy' },
      ],
      matches: [{ round: 1, a: 'Ana', b: 'Ben', result: 'A' }, { round: 2, a: 'Ben', b: 'Cy', result: 'W' }, { round: 2, a: 'Ana', b: 'Nobody', result: 'A' }],
    }, '.')
    expect(imp.events[0]).toMatchObject({ id: 'manual:tuesday-constructed-2026-11-24', tier: 'local', fullStandings: true })
    expect(imp.entries).toHaveLength(3)
    expect(imp.pendingLinks).toHaveLength(1)
    expect(imp.matches).toHaveLength(2)
    expect(imp.warnings.some((w) => w.includes('Nobody'))).toBe(true)
  })
  it('imports pairings CSV entered from both sides only once', () => {
    const imp = importCsv('event,date,round,player,opponent,result\nT,2026-11-24,1,Ana,Ben,W\nT,2026-11-24,1,Ben,Ana,L\n', '.')
    expect(imp.matches).toHaveLength(1)
    expect(imp.matches[0].result).toBe('A')
  })
})

describe('articles', () => {
  it('counts card and avatar mentions, skipping sentence-initial word-like names', () => {
    const m = extractMentions('Necromancer is everywhere. Firebolts and Firebolts again. Flood the board. Cast Flood when ahead.')
    expect(m.find((x) => x.avatar === 'Necromancer')?.count).toBe(1)
    expect(m.find((x) => x.card === 'Firebolts')?.count).toBe(2)
    expect(m.find((x) => x.card === 'Flood')?.count).toBe(1)
  })
  it('parses RSS and Atom', () => {
    const rss = parseFeed('<rss><channel><item><title>Necro primer</title><link>https://x.test/a</link><pubDate>Tue, 24 Nov 2026 10:00:00 GMT</pubDate><description>All about Necromancer</description></item></channel></rss>')
    expect(rss[0]).toMatchObject({ url: 'https://x.test/a', date: '2026-11-24', title: 'Necro primer' })
    const atom = parseFeed('<feed><entry><title>T</title><link href="https://x.test/b"/><updated>2026-11-20T00:00:00Z</updated></entry></feed>')
    expect(atom[0]).toMatchObject({ url: 'https://x.test/b', date: '2026-11-20' })
  })
})
