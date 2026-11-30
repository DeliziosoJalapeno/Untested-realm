// Archetypes. Sorcery decks are defined first by Avatar and then by elements (an Air/Water Necromancer
// and a Fire Necromancer are different decks), which is also how sorcerycard.io and Play Sorcery Online
// group them — so the default archetype is "<elements> <avatar>" and our numbers line up with theirs.
// Within an archetype, lists are clustered into VARIANTS by spellbook similarity, so "Fire Necromancer"
// can show its aggro and midrange builds separately. The team can name archetypes explicitly in
// config/archetypes.json (e.g. "Bone Tide" = Necromancer + Bone Jumble) and those rules win.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deckElements, titleCase, type Element } from '../cards'
import { cosine } from '../util/stats'
import type { DeckList, MetaEntry } from '../types'

export interface ArchetypeRule {
  name: string
  avatar?: string
  /** all of these elements must be present */
  elements?: string[]
  /** every one of these cards must be in the spellbook/atlas */
  requires?: string[]
  /** at least `minAny` (default 1) of these */
  any?: string[]
  minAny?: number
}

const RULES_FILE = resolve(import.meta.dirname, '../../config/archetypes.json')
let rules: ArchetypeRule[] | null = null
export function archetypeRules(): ArchetypeRule[] {
  if (!rules) rules = existsSync(RULES_FILE) ? (JSON.parse(readFileSync(RULES_FILE, 'utf8')).archetypes ?? []) : []
  return rules!
}
export function setArchetypeRules(r: ArchetypeRule[] | null) { rules = r }

/** Elements in a stable (alphabetical) order, so keys match PSO's colour sets. */
export function archetypeKey(avatar: string, elements: string[]): string {
  return `${avatar}|${[...elements].map((e) => e.toLowerCase()).sort().join('+') || 'none'}`
}

export function defaultName(avatar: string, elements: string[]): string {
  const els = [...elements].map((e) => e.toLowerCase()).sort()
  return `${els.length ? els.map(titleCase).join('/') + ' ' : ''}${avatar || 'Unknown'}`
}

function has(deck: DeckList, card: string) { return (deck.spellbook[card] ?? 0) > 0 || (deck.atlas[card] ?? 0) > 0 }

export interface Classified { key: string; name: string; avatar: string; elements: Element[]; named: boolean }

export function classifyDeck(deck: DeckList, override?: string): Classified {
  const elements = deckElements(deck)
  const avatar = deck.avatar || 'Unknown'
  if (override) return { key: `named:${override}`, name: override, avatar, elements, named: true }
  for (const r of archetypeRules()) {
    if (r.avatar && r.avatar.toLowerCase() !== avatar.toLowerCase()) continue
    if (r.elements && !r.elements.every((e) => elements.includes(e.toLowerCase() as Element))) continue
    if (r.requires && !r.requires.every((c) => has(deck, c))) continue
    if (r.any && r.any.filter((c) => has(deck, c)).length < (r.minAny ?? 1)) continue
    return { key: `named:${r.name}`, name: r.name, avatar, elements, named: true }
  }
  return { key: archetypeKey(avatar, elements), name: defaultName(avatar, elements), avatar, elements, named: false }
}

export interface Variant { label: string; entries: string[]; distinctive: string[] }

const spellVector = (d: DeckList) => new Map(Object.entries(d.spellbook))

/** Greedy single-pass clustering on spellbook cosine similarity (lists are small; this is plenty). */
export function clusterVariants(entries: MetaEntry[], threshold = 0.62): Variant[] {
  if (entries.length < 4) return [{ label: 'all lists', entries: entries.map((e) => e.id), distinctive: [] }]
  const clusters: { centroid: Map<string, number>; members: MetaEntry[] }[] = []
  for (const e of entries) {
    const v = spellVector(e.deck)
    let best = -1, bestSim = threshold
    for (const [i, c] of clusters.entries()) { const s = cosine(v, c.centroid); if (s >= bestSim) { best = i; bestSim = s } }
    if (best < 0) { clusters.push({ centroid: new Map(v), members: [e] }); continue }
    const c = clusters[best]
    c.members.push(e)
    const n = c.members.length
    for (const k of new Set([...c.centroid.keys(), ...v.keys()])) c.centroid.set(k, ((c.centroid.get(k) ?? 0) * (n - 1) + (v.get(k) ?? 0)) / n)
  }
  // fold singletons into their nearest cluster so variants are meaningful
  const big = clusters.filter((c) => c.members.length >= 2)
  if (!big.length) return [{ label: 'all lists', entries: entries.map((e) => e.id), distinctive: [] }]
  for (const c of clusters.filter((c) => c.members.length < 2)) {
    const v = c.centroid
    const tgt = big.reduce((a, b) => (cosine(v, a.centroid) >= cosine(v, b.centroid) ? a : b))
    tgt.members.push(...c.members)
  }
  // distinctive cards: played much more in this variant than in the archetype as a whole
  const rate = (ms: MetaEntry[], card: string) => ms.filter((m) => (m.deck.spellbook[card] ?? 0) > 0).length / ms.length
  const allCards = new Set(entries.flatMap((e) => Object.keys(e.deck.spellbook)))
  return big
    .sort((a, b) => b.members.length - a.members.length)
    .map((c) => {
      const distinctive = [...allCards]
        .map((card) => ({ card, lift: rate(c.members, card) - rate(entries, card), r: rate(c.members, card) }))
        .filter((x) => x.r >= 0.6 && x.lift >= 0.2)
        .sort((a, b) => b.lift - a.lift)
        .slice(0, 4)
        .map((x) => x.card)
      return { label: distinctive.length ? distinctive.slice(0, 2).join(' + ') : 'stock', entries: c.members.map((m) => m.id), distinctive }
    })
}
