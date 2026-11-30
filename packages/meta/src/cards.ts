// Card-level knowledge the analysis needs: canonical names, a deck's element identity, and each card's
// strategic ROLES — what it threatens and what it answers. Roles come from the engine's card data
// (keywords, types, stats) plus the mechanic-tag taxonomy, and can be corrected by hand in
// config/roles.json, because a pro's read on a card beats a tag heuristic.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { allCards, findCard, getKeywords } from '../../shared/src/cards/db'
import { cardTags } from '../../shared/src/cards/tags'
import type { CardDef } from '../../shared/src/engine/types'
import type { DeckList } from './types'

export type Element = 'air' | 'earth' | 'fire' | 'water'
export const ELEMENTS: readonly Element[] = ['air', 'earth', 'fire', 'water']

/** Threat roles: things a deck PRESENTS that the opponent must deal with. */
export type ThreatRole = 'airborne' | 'artifact' | 'aura' | 'evasive' | 'big' | 'swarm' | 'graveyard' | 'burn'
/** Answer roles: things a deck can DO about a threat. */
export type AnswerRole = 'anti_air' | 'art_removal' | 'aura_removal' | 'hard_removal' | 'sweeper' | 'grave_hate' | 'lifegain' | 'evasion_hate'
export type Role = ThreatRole | AnswerRole

/** Each threat axis and the answers that cover it. The "holes" analysis compares how much of the field
 *  presents a threat with how many answers to it the field carries. */
export const AXES: { threat: ThreatRole; answers: AnswerRole[]; label: string; threshold: number }[] = [
  { threat: 'artifact', answers: ['art_removal'], label: 'Artifacts that act on the board', threshold: 3 },
  { threat: 'aura', answers: ['aura_removal'], label: 'Auras', threshold: 3 },
  { threat: 'airborne', answers: ['anti_air', 'hard_removal'], label: 'Airborne threats', threshold: 6 },
  { threat: 'evasive', answers: ['evasion_hate', 'sweeper'], label: 'Stealth / Voidwalk / Burrowing / Submerge', threshold: 5 },
  { threat: 'swarm', answers: ['sweeper'], label: 'Go-wide (cheap minions, tokens)', threshold: 14 },
  { threat: 'big', answers: ['hard_removal'], label: 'Big minions (power 5+)', threshold: 5 },
  { threat: 'graveyard', answers: ['grave_hate'], label: 'Cemetery recursion', threshold: 4 },
  { threat: 'burn', answers: ['lifegain'], label: 'Direct damage to the Avatar', threshold: 6 },
]

const ROLE_FILE = resolve(import.meta.dirname, '../config/roles.json')
type RoleOverrides = Record<string, { add?: Role[]; remove?: Role[] }>
let overrides: RoleOverrides | null = null
function roleOverrides(): RoleOverrides {
  if (overrides) return overrides
  overrides = existsSync(ROLE_FILE) ? (JSON.parse(readFileSync(ROLE_FILE, 'utf8')).cards ?? {}) : {}
  return overrides!
}

const REMOVAL = ['destroy', 'banish', 'kill']
const anyOf = (t: Set<string>, xs: string[]) => xs.some((x) => t.has(x))

function computeRoles(def: CardDef): Set<Role> {
  const t = new Set(cardTags(def.name))
  const kw = getKeywords(def.name)
  const r = new Set<Role>()
  const isMinion = def.type === 'Minion'
  const power = def.attack ?? 0
  const cost = def.cost ?? 0
  // ---- threats ----
  if (isMinion && kw.airborne) r.add('airborne')
  // artifacts as THREATS: ones that act on the board. Ramp and tutor pieces (Cores, Toolbox, Key to the City)
  // and 1-cost utility relics that never touch the opponent (Torshammar Trinket) aren't worth a removal spell.
  if (def.type === 'Artifact' && !def.subtypes?.includes('Automaton') && !anyOf(t, ['ramp', 'tutor']) && (t.has('hits_enemy') || (cost >= 2 && anyOf(t, ['buff', 'card_advantage', 'damage', 'spellcaster', 'protect', 'summon'])))) r.add('artifact')
  if (def.type === 'Aura') r.add('aura')
  if (isMinion && (kw.stealth || kw.voidwalk || kw.burrowing || kw.submerge)) r.add('evasive')
  if (isMinion && power >= 5) r.add('big')
  if ((isMinion && cost <= 2) || (t.has('token') && t.has('summon'))) r.add('swarm')
  if (t.has('reanimate') || (t.has('cemetery') && t.has('hits_ally') && t.has('summon'))) r.add('graveyard')
  if (def.type !== 'Site' && t.has('damage') && t.has('affects_avatar') && t.has('hits_enemy') && !isMinion) r.add('burn')
  // ---- answers ----
  if (isMinion && (kw.airborne || (kw.ranged ?? 0) > 0)) r.add('anti_air')
  if (t.has('projectile') && t.has('hits_enemy')) r.add('anti_air')
  if (t.has('affects_artifact') && t.has('hits_enemy') && anyOf(t, [...REMOVAL, 'removal', 'transform', 'control', 'bounce'])) r.add('art_removal')
  if (t.has('affects_aura') && t.has('hits_enemy')) r.add('aura_removal')
  if (t.has('affects_minion') && t.has('hits_enemy') && anyOf(t, REMOVAL) && (t.has('single_target') || t.has('targeted'))) r.add('hard_removal')
  if (t.has('mass') && t.has('affects_minion') && t.has('hits_enemy') && anyOf(t, [...REMOVAL, 'damage']) && !t.has('projectile') && def.type !== 'Site') r.add('sweeper')
  if (t.has('cemetery') && t.has('hits_enemy') && anyOf(t, ['banish', 'removal'])) r.add('grave_hate')
  if (t.has('lifegain')) r.add('lifegain')
  if (t.has('hits_enemy') && anyOf(t, REMOVAL) && anyOf(t, ['affects_submerged', 'affects_burrowed', 'affects_void']) && t.has('mass')) r.add('evasion_hate')
  const o = roleOverrides()[def.name]
  for (const x of o?.add ?? []) r.add(x)
  for (const x of o?.remove ?? []) r.delete(x)
  return r
}

const roleCache = new Map<string, Set<Role>>()
export function cardRoles(name: string): Set<Role> {
  let r = roleCache.get(name)
  if (!r) {
    const def = findCard(name)
    r = def ? computeRoles(def) : new Set()
    roleCache.set(name, r)
  }
  return r
}
export function resetRoleCache() { roleCache.clear(); overrides = null }

/** Canonical card name (fixes case, curly quotes, accents the way findCard does); unknown names pass through. */
export function canonical(name: string): string {
  const clean = name.trim().replace(/[’‘]/g, "'")
  return findCard(clean)?.name ?? findCard(stripAccents(clean))?.name ?? accentless.get(stripAccents(clean).toLowerCase()) ?? clean
}
const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
const accentless = new Map(allCards.map((c) => [stripAccents(c.name).toLowerCase(), c.name]))

export function isKnownCard(name: string): boolean { return !!findCard(name) }

/** Threshold pips per element over the spellbook (copies × pips). Sites are left out: a splash site
 *  for a utility ability shouldn't change what the deck IS. */
export function elementWeights(deck: DeckList): Record<Element, number> {
  const w: Record<Element, number> = { air: 0, earth: 0, fire: 0, water: 0 }
  for (const [name, n] of Object.entries(deck.spellbook)) {
    const def = findCard(name)
    if (!def || def.type === 'Site') continue
    for (const e of ELEMENTS) w[e] += (def.thresholds?.[e] ?? 0) * n
  }
  return w
}

/** The deck's elements, strongest first: every element carrying at least 12% of the threshold pips (or
 *  8+ pips — a real splash). Matches how Play Sorcery Online and sorcerycard.io label "colors". */
export function deckElements(deck: DeckList): Element[] {
  const w = elementWeights(deck)
  const total = ELEMENTS.reduce((a, e) => a + w[e], 0)
  if (!total) return []
  return ELEMENTS.filter((e) => w[e] / total >= 0.12 || w[e] >= 8).sort((a, b) => w[b] - w[a])
}

export const titleCase = (e: string) => e[0].toUpperCase() + e.slice(1)

/** Role counts for a deck: copies of cards carrying each role. */
export function deckRoleCounts(deck: DeckList): Record<Role, number> {
  const out = {} as Record<Role, number>
  for (const [name, n] of [...Object.entries(deck.spellbook), ...Object.entries(deck.atlas)]) {
    for (const r of cardRoles(name)) out[r] = (out[r] ?? 0) + n
  }
  return out
}

export function deckSize(deck: DeckList): { spellbook: number; atlas: number } {
  const s = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)
  return { spellbook: s(deck.spellbook), atlas: s(deck.atlas) }
}

export const avatarNames = new Set(allCards.filter((c) => c.type === 'Avatar').map((c) => c.name))
