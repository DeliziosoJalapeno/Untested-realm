// Play Sorcery Online — tens of thousands of online constructed games. Tournament results say what wins
// at the top tables; PSO says how archetypes and cards perform across a huge sample of ordinary games.
// We read the snapshot the game already keeps (packages/shared/src/cards/psoStats.json, refreshed by the
// "PSO stats" workflow) — this package never calls the PSO API itself.
// Data: Play Sorcery Online (https://playsorceryonline.com/) — credit PSO on any page that shows it.
import { psoCard, psoInfo, psoMeta, type PsoCardStats } from '../../../shared/src/cards/pso'
import { allCards } from '../../../shared/src/cards/db'
import { archetypeKey } from '../analysis/archetypes'

export interface PsoArchetype { key: string; avatar: string; elements: string[]; share: number; winRate: number | null; games: number }

const avatarByLower = new Map(allCards.filter((c) => c.type === 'Avatar').map((c) => [c.name.toLowerCase(), c.name]))

/** PSO avatar+colour combinations keyed the same way our classifier keys archetypes. */
export function psoArchetypes(): Map<string, PsoArchetype> {
  const out = new Map<string, PsoArchetype>()
  for (const r of psoMeta.combinations) {
    if (r.avatars.length !== 1 || !r.colors) continue
    const avatar = avatarByLower.get(r.avatars[0].toLowerCase()) ?? r.avatars[0]
    const elements = [...r.colors].map((c) => c.toLowerCase())
    const key = archetypeKey(avatar, elements)
    out.set(key, { key, avatar, elements, share: r.share, winRate: r.winRate, games: r.games ?? 0 })
  }
  return out
}

/** Per-avatar PSO rows (all colours together). */
export function psoAvatars(): Map<string, { share: number; winRate: number | null; games: number }> {
  const out = new Map<string, { share: number; winRate: number | null; games: number }>()
  for (const r of psoMeta.avatars) {
    if (r.avatars.length !== 1) continue
    out.set(avatarByLower.get(r.avatars[0].toLowerCase()) ?? r.avatars[0], { share: r.share, winRate: r.winRate, games: r.games ?? 0 })
  }
  return out
}

export { psoCard, psoInfo, type PsoCardStats }
