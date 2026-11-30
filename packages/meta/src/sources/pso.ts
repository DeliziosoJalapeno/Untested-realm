// Play Sorcery Online: tens of thousands of online constructed games. Tournament results say what wins
// at the top tables. PSO says how archetypes and cards perform across a huge sample of ordinary games.
//
// Meta Lab never calls the PSO API. Realmforge already fetches it (its own key, the server's daily check
// and the "PSO stats" workflow) and writes packages/shared/src/cards/psoStats.json. Meta Lab INGESTS that
// file, and keeps whichever copy is newest by `releasedThrough`:
//   - the copy bundled at start (the shared package's import);
//   - the file on disk, re-read on each refresh (a long-running process sees a new commit without a restart);
//   - main's copy on GitHub (MetaService on the server), so a release the workflow commits tonight reaches the
//     Meta Lab tab without waiting for a redeploy.
// Data: Play Sorcery Online (https://playsorceryonline.com/). Credit PSO on any page that shows it.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import bundled from '../../../shared/src/cards/psoStats.json'
import { allCards } from '../../../shared/src/cards/db'
import type { PsoCardStats, PsoMetaRow } from '../../../shared/src/cards/pso'
import { archetypeKey } from '../analysis/archetypes'

export interface PsoData {
  source: string
  format: string
  releasedThrough: string
  totalGames: number
  cards: Record<string, PsoCardStats>
  meta: { avatars: PsoMetaRow[]; combinations: PsoMetaRow[] }
}

export const PSO_FILE = resolve(import.meta.dirname, '../../../shared/src/cards/psoStats.json')
export const PSO_MAIN_URL = 'https://raw.githubusercontent.com/BarelyCoded/Untested-realm/main/packages/shared/src/cards/psoStats.json'

let current: PsoData = bundled as unknown as PsoData
let currentFrom = 'bundled snapshot'

export function isPsoData(x: unknown): x is PsoData {
  const d = x as PsoData
  return !!d && typeof d.releasedThrough === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.releasedThrough) && typeof d.totalGames === 'number'
    && !!d.cards && typeof d.cards === 'object' && Array.isArray(d.meta?.avatars) && Array.isArray(d.meta?.combinations)
}

/** Use `d` if it is a newer release than the one in use. Returns true when it was taken. */
export function offerPso(d: unknown, from: string): boolean {
  if (!isPsoData(d) || d.releasedThrough <= current.releasedThrough) return false
  current = d
  currentFrom = from
  memo = null
  return true
}

/** Re-read psoStats.json from disk and take it if it is newer. */
export function reloadPsoFile(path = PSO_FILE): boolean {
  if (!existsSync(path)) return false
  try { return offerPso(JSON.parse(readFileSync(path, 'utf8')), 'psoStats.json on disk') } catch { return false }
}

/** for tests */
export function resetPso(d: PsoData = bundled as unknown as PsoData) { current = d; currentFrom = 'bundled snapshot'; memo = null }

export const psoInfo = () => ({ releasedThrough: current.releasedThrough, totalGames: current.totalGames, from: currentFrom })
export const psoCard = (name: string): PsoCardStats | undefined => current.cards[name]

export interface PsoArchetype { key: string; avatar: string; elements: string[]; share: number; winRate: number | null; games: number }

const avatarByLower = new Map(allCards.filter((c) => c.type === 'Avatar').map((c) => [c.name.toLowerCase(), c.name]))
let memo: { arch: Map<string, PsoArchetype>; av: Map<string, { share: number; winRate: number | null; games: number }> } | null = null

function derived() {
  if (memo) return memo
  const arch = new Map<string, PsoArchetype>()
  for (const r of current.meta.combinations) {
    if (r.avatars.length !== 1 || !r.colors) continue
    const avatar = avatarByLower.get(r.avatars[0].toLowerCase()) ?? r.avatars[0]
    const elements = [...r.colors].map((c) => c.toLowerCase())
    const key = archetypeKey(avatar, elements)
    arch.set(key, { key, avatar, elements, share: r.share, winRate: r.winRate, games: r.games ?? 0 })
  }
  const av = new Map<string, { share: number; winRate: number | null; games: number }>()
  for (const r of current.meta.avatars) {
    if (r.avatars.length !== 1) continue
    av.set(avatarByLower.get(r.avatars[0].toLowerCase()) ?? r.avatars[0], { share: r.share, winRate: r.winRate, games: r.games ?? 0 })
  }
  memo = { arch, av }
  return memo
}

/** PSO avatar+colour combinations keyed the same way our classifier keys archetypes. */
export const psoArchetypes = (): Map<string, PsoArchetype> => derived().arch
/** Per-avatar PSO rows (all colours together). */
export const psoAvatars = () => derived().av

export type { PsoCardStats }
