// Card packages (cardPackages.ts): every card is real, implemented and within its copy limit; adding a package
// raises cards to the package's count without lowering what the deck already has, respects copy limits,
// Pathfinder's no-duplicate atlas and Magician's sites-in-the-spellbook, and fills the collection.
import { describe, it, expect } from 'vitest'
import '../src/cards/scripts/index'
import { CARD_PACKAGES, findPackage, applyPackage, packageChanges, packageElements, packageFit, deckCopyLimit, findCard, cardSupport, type DeckList } from '../src'

const deck = (over: Partial<DeckList> = {}): DeckList => ({ name: 'T', avatar: 'Interrogator', spellbook: {}, atlas: {}, ...over })

describe('card packages', () => {
  it('lists only real, implemented cards, within their copy limits, with unique ids', () => {
    expect(new Set(CARD_PACKAGES.map((p) => p.id)).size).toBe(CARD_PACKAGES.length)
    for (const p of CARD_PACKAGES) {
      expect(Object.keys(p.cards).length + Object.keys(p.collection ?? {}).length, p.id).toBeGreaterThan(0)
      for (const [name, q] of Object.entries(p.cards)) {
        const def = findCard(name)
        expect(def, `${p.id}: ${name}`).toBeTruthy()
        expect(def!.type, `${p.id}: ${name} is not an avatar`).not.toBe('Avatar')
        expect(cardSupport(def!), `${p.id}: ${name}`).not.toBe('unsupported')
        expect(q, `${p.id}: ${name}`).toBeLessThanOrEqual(deckCopyLimit('Sorcerer', name))
      }
      for (const name of Object.keys(p.collection ?? {})) expect(findCard(name), `${p.id}: ${name}`).toBeTruthy()
      for (const a of p.avatars ?? []) expect(findCard(a)?.type, `${p.id}: ${a}`).toBe('Avatar')
    }
  })

  it('adds a package: spells to the spellbook, sites to the atlas', () => {
    const d = applyPackage(deck(), findPackage('fire-splash')!)
    expect(d.spellbook).toEqual({ 'War Horse': 3, 'Wild Fanatic': 4, 'Vile Imp': 3, 'Quarrelsome Kobolds': 3 })
    const s = applyPackage(deck(), findPackage('dual-air-water-fire')!)
    expect(s.atlas).toEqual({ Lighthouse: 3, Ruins: 3, Oasis: 3 })
    expect(s.spellbook).toEqual({})
  })

  it('raises cards to the package count, keeps higher counts, and never passes the copy limit', () => {
    const before = deck({ spellbook: { 'Wild Fanatic': 2, 'War Horse': 3, 'Vile Imp': 4 } })
    const d = applyPackage(before, findPackage('fire-splash')!)
    expect(d.spellbook['Wild Fanatic']).toBe(4)
    expect(d.spellbook['War Horse']).toBe(3)
    expect(d.spellbook['Vile Imp'], 'a higher count is kept').toBe(4)
    expect(before.spellbook['Wild Fanatic'], 'the original deck is untouched').toBe(2)
    const changes = packageChanges(before, findPackage('fire-splash')!)
    expect(changes.map((c) => c.name).sort()).toEqual(['Quarrelsome Kobolds', 'Wild Fanatic'])
  })

  it("caps sites at one for Pathfinder, and puts sites in Magician's spellbook", () => {
    const pf = applyPackage(deck({ avatar: 'Pathfinder' }), findPackage('air-sites')!)
    expect(pf.atlas['Mountain Peaks']).toBe(1)
    expect(pf.atlas['Wuthering Heights']).toBe(1)
    const capped = packageChanges(deck({ avatar: 'Pathfinder' }), findPackage('air-sites')!).find((c) => c.name === 'Mountain Peaks')!
    expect(capped).toMatchObject({ to: 1, wanted: 3 })
    const mg = applyPackage(deck({ avatar: 'Magician' }), findPackage('dual-earth')!)
    expect(mg.spellbook).toEqual({ Steppe: 3, Windmill: 3, Aqueduct: 3 })
    expect(mg.atlas).toEqual({})
  })

  it("fills the collection (Imposter's masks, Toolbox kits)", () => {
    const d = applyPackage(deck({ avatar: 'Imposter', collection: { Witch: 1, 'Zap!': 1 } }), findPackage('imposter-masks')!)
    expect(Object.keys(d.collection!)).toHaveLength(11)
    expect(d.collection!.Witch).toBe(1)
    expect(d.spellbook).toEqual({})
  })

  it('knows which elements a package needs and whether it suits a deck', () => {
    expect(packageElements(findPackage('north-south')!)).toEqual({ air: 2, water: 2 })
    expect(packageElements(findPackage('air-sites')!), 'sites need no threshold').toEqual({})
    const airWater = deck({ spellbook: { 'Sissi Marksmen': 3, 'Riptide': 3 } })
    expect(packageFit(findPackage('fire-splash')!, airWater)).toEqual({ forAvatar: true, newElements: ['fire'] })
    expect(packageFit(findPackage('fire-burn')!, airWater)).toEqual({ forAvatar: false, newElements: ['fire'] })
    expect(packageFit(findPackage('interrogator-core')!, airWater).forAvatar).toBe(true)
    expect(packageFit(findPackage('north-south')!, airWater).newElements).toEqual([])
  })
})
