// The Meta Lab testing log: every practice game a player records (which deck they played, which
// archetype they faced, the result), kept per account so it follows them across devices.
//
// Games carry their own id and `updatedAt`, so two devices that both logged games offline merge
// cleanly: the union of games, the newest edit of each, and deletions kept as tombstones so a game
// removed on one device doesn't come back from another. The focus-deck list (the player's plan) is
// one block, newest wins.

export const VENUES = ['realmforge-bot', 'realmforge-online', 'paper', 'pso', 'other'] as const
export type Venue = (typeof VENUES)[number]

export interface TestGame {
  id: string
  /** when the game was played (epoch ms) */
  at: number
  /** last edit (epoch ms); decides merges */
  updatedAt: number
  deleted?: boolean
  myDeck: string
  myArchetype: string
  oppArchetype: string
  oppDeck?: string
  result: 'W' | 'L' | 'D'
  onPlay?: boolean | null
  venue: Venue
  notes?: string
  /** logged by Realmforge itself at the end of a game against the computer */
  auto?: boolean
  /** voided: kept in the history (with the reason) but left out of every record and target */
  void?: string
  /** changed by hand after it was logged */
  edited?: boolean
}

export interface FocusDeck { deck: string; archetype: string; role: 'primary' | 'secondary' | 'experiment' }

export interface TestingLog {
  games: TestGame[]
  focus?: FocusDeck[]
  focusUpdatedAt?: number
}

const MAX_GAMES = 5000
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 4102444800000 ? v : null)

export function sanitizeGame(g: unknown): TestGame | null {
  if (!g || typeof g !== 'object') return null
  const o = g as Record<string, unknown>
  const id = str(o.id, 40)
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return null
  const at = num(o.at), updatedAt = num(o.updatedAt)
  if (!at || !updatedAt) return null
  if (o.deleted === true) return { id, at, updatedAt, deleted: true, myDeck: '', myArchetype: '', oppArchetype: '', result: 'D', venue: 'other' }
  const result = o.result === 'W' || o.result === 'L' || o.result === 'D' ? o.result : null
  const myArchetype = str(o.myArchetype, 60), oppArchetype = str(o.oppArchetype, 60)
  if (!result || !oppArchetype) return null
  const venue = (VENUES as readonly string[]).includes(o.venue as string) ? (o.venue as Venue) : 'other'
  const out: TestGame = { id, at, updatedAt, myDeck: str(o.myDeck, 80), myArchetype, oppArchetype, result, venue }
  const oppDeck = str(o.oppDeck, 80)
  if (oppDeck) out.oppDeck = oppDeck
  if (o.onPlay === true || o.onPlay === false) out.onPlay = o.onPlay
  const notes = str(o.notes, 500)
  if (notes) out.notes = notes
  if (o.auto === true) out.auto = true
  if (o.edited === true) out.edited = true
  const v = str(o.void, 80)
  if (v) out.void = v
  return out
}

function sanitizeFocus(f: unknown): FocusDeck[] | undefined {
  if (!Array.isArray(f)) return undefined
  const roles = ['primary', 'secondary', 'experiment']
  return f.slice(0, 8).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>
    const deck = str(o.deck, 80), archetype = str(o.archetype, 60)
    return deck && roles.includes(o.role as string) ? [{ deck, archetype, role: o.role as FocusDeck['role'] }] : []
  })
}

export function sanitizeLog(v: unknown): TestingLog {
  const o = (v ?? {}) as Record<string, unknown>
  const games = (Array.isArray(o.games) ? o.games : []).map(sanitizeGame).filter((g): g is TestGame => !!g)
  const out: TestingLog = { games }
  const focus = sanitizeFocus(o.focus)
  const fu = num(o.focusUpdatedAt)
  if (focus && fu) { out.focus = focus; out.focusUpdatedAt = fu }
  return out
}

/** Union by id, newest `updatedAt` wins; focus block newest wins; capped to the most recent games. */
export function mergeLogs(a: TestingLog | null, b: TestingLog | null): TestingLog {
  const byId = new Map<string, TestGame>()
  for (const g of [...(a?.games ?? []), ...(b?.games ?? [])]) {
    const cur = byId.get(g.id)
    if (!cur || g.updatedAt > cur.updatedAt) byId.set(g.id, g)
  }
  const games = [...byId.values()].sort((x, y) => x.at - y.at).slice(-MAX_GAMES)
  const out: TestingLog = { games }
  const fa = a?.focusUpdatedAt ?? 0, fb = b?.focusUpdatedAt ?? 0
  const pick = fb > fa ? b : a
  if (pick?.focus && pick.focusUpdatedAt) { out.focus = pick.focus; out.focusUpdatedAt = pick.focusUpdatedAt }
  return out
}
