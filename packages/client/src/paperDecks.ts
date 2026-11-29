// Decks the player has built in paper ("sleeved"), and which of their cards those decks are using.
//
// The deck builder lets the player mark a deck as sleeved; any card in the deck being edited that is also
// in a different sleeved deck is flagged there ("in Cold Snap ×2"), so a new build shows up front which
// copies are already in a deck box. Kept in this browser (localStorage), by deck name.
import type { DeckList } from '@sorcery/shared'

const KEY = 'sorcery-sleeved'
/** The decks the player had built in paper when this arrived (Nov 2026); used until they change the list. */
const STARTING = ['Cold Snap', 'Lava Boy', 'Bone Tide (paper)']

const listeners = new Set<() => void>()
export function subscribeSleeved(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function loadSleeved(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw !== null) return new Set(JSON.parse(raw) as string[])
  } catch { /* storage blocked or bad JSON: fall back */ }
  return new Set(STARTING)
}

export function setSleeved(name: string, on: boolean): void {
  const s = loadSleeved()
  if (on) s.add(name)
  else s.delete(name)
  try { localStorage.setItem(KEY, JSON.stringify([...s])) } catch { /* storage blocked */ }
  for (const l of listeners) l()
}

export interface InUse { deck: string; copies: number }

/** card name → the sleeved decks (other than `except`) that use it, and how many copies each. Every
 *  pile counts — spellbook, atlas and the deck's collection — since each is a physical card in the box. */
export function cardsInSleeved(decks: DeckList[], except?: string): Map<string, InUse[]> {
  const sleeved = loadSleeved()
  const out = new Map<string, InUse[]>()
  const seen = new Set<string>()
  for (const d of decks) {
    if (!sleeved.has(d.name) || d.name === except || seen.has(d.name)) continue
    seen.add(d.name)
    const all: Record<string, number> = {}
    for (const pile of [d.spellbook, d.atlas, d.collection ?? {}]) for (const [n, c] of Object.entries(pile)) all[n] = (all[n] ?? 0) + c
    for (const [n, c] of Object.entries(all)) {
      if (c <= 0) continue
      if (!out.has(n)) out.set(n, [])
      out.get(n)!.push({ deck: d.name, copies: c })
    }
  }
  return out
}

/** "in Cold Snap ×2, Bone Tide (paper) ×1" */
export function describeInUse(uses: InUse[]): string {
  return uses.map((u) => `${u.deck} ×${u.copies}`).join(', ')
}
