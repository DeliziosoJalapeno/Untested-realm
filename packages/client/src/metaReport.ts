// The Meta Lab report as the client reads it from /api/meta/report. It mirrors the fields of
// packages/meta/src/report/build.ts that the Meta Lab page shows; the client never imports the analysis
// code itself (it runs on the server, where the data and the sources are).

export interface MetaArchetype {
  key: string
  name: string
  avatar: string
  elements: string[]
  entries: number
  events: number
  topShare: number
  pointsShare: number
  fieldShare: number | null
  wins: number
  top4: number
  top8: number
  matchWinRate: number | null
  pso: { share: number; winRate: number | null; games: number } | null
  momentum: number
  buzz: number
  projected: number
  strength: number
  lastSeen: string
  bestFinish: { placement: number; event: string; date: string } | null
  variants: { label: string; lists: number; distinctive: string[] }[]
  core: { card: string; rate: number; avg: number }[]
  flex: { card: string; rate: number; avg: number }[]
  sampleDeck?: { url?: string; player: string; event: string; placement?: number }
}

export interface MetaHole {
  kind: 'soft-axis' | 'open-lane' | 'sleeper-archetype' | 'overperformer' | 'hype-trap' | 'counter-pick' | 'sleeper-card' | 'rising-tech'
  severity: number
  title: string
  detail: string
  evidence: string[]
  cards?: { name: string; note: string }[]
}

export interface MetaEV { key: string; name: string; ev: number; evidence: number; best: { name: string; p: number; share: number }[]; worst: { name: string; p: number; share: number }[] }
export interface MetaAxis { threat: string; label: string; threatShare: number; answersPerDeck: number; unprepared: number; presenters: { name: string; rate: number; share: number }[] }
export interface MetaCard { card: string; type: string; adoption: number; recent: number; earlier: number; delta: number; avgCopies: number; decks: number; archetypes: { name: string; rate: number; lists: number }[]; psoImpact: number | null }
export interface MetaTesting { opponent: string; share: number; p: number; n: number; real: number; hours: number; why: string }
export interface MetaPrep { name: string; archetype: string; ev: number; evidence: number; testing: MetaTesting[]; exposure: { label: string; fieldThreat: number; answers: number; prepared: number }[]; suggestions: { label: string; cards: { name: string; note: string }[] }[] }

export interface MetaReport {
  generatedAt: string
  asOf: string
  target: { name: string; date?: string | null }
  window: { from: string; to: string }
  recentFrom: string
  settings: { halfLifeDays: number; windowDays: number; tierWeights: Record<string, number> }
  totals: { events: number; decks: number; players: number; byTier: Record<string, number>; withMatches: number; articles: number }
  sources: { name: string; detail: string }[]
  archetypes: MetaArchetype[]
  matrix: { keys: string[]; names: string[]; p: number[][]; n: number[][]; real: number[][] }
  ev: MetaEV[]
  axes: MetaAxis[]
  holes: MetaHole[]
  cards: MetaCard[]
  prep: MetaPrep[]
  events: { id: string; name: string; date: string; tier: string; players?: number; decks: number; url?: string; source: string }[]
  articles: { title: string; url: string; date: string; source: string; mentions: string[] }[]
  freshness: { newestEvent: string | null; daysSinceNewestEvent: number | null; eventsStale: boolean; psoReleasedThrough: string; psoFrom: string; daysSincePso: number; psoStale: boolean; stale: boolean }
  warnings: string[]
}

export interface MetaStatus {
  asOf: string | null; lastSync: string | null; syncing: boolean; lastError: string | null; lastResult: string | null; events: number; decks: number; syncEnabled: boolean
  pso?: { releasedThrough: string; totalGames: number; from: string; checkedAt: string | null; lastError: string | null }
}

export interface MetaEvaluation {
  name: string
  archetype: string
  elements: string[]
  inField: { projected: number; lists: number; wins: number } | null
  ev: number | null
  evidence: number
  testing: MetaTesting[]
  exposure: { label: string; fieldThreat: number; answers: number; prepared: number }[]
  suggestions: { label: string; cards: { name: string; note: string }[] }[]
  warnings: string[]
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`)
  return body as T
}

export const fetchMetaReport = (): Promise<MetaReport> => fetch('/api/meta/report').then((r) => json<MetaReport>(r))
export const fetchMetaStatus = (): Promise<MetaStatus> => fetch('/api/meta/status').then((r) => json<MetaStatus>(r))
export function evaluateDeck(deck: { name: string; avatar: string; spellbook: Record<string, number>; atlas: Record<string, number> }): Promise<MetaEvaluation> {
  return fetch('/api/meta/evaluate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deck }) }).then((r) => json<MetaEvaluation>(r))
}
export function refreshMeta(token: string | null): Promise<MetaStatus & { started: boolean }> {
  return fetch('/api/meta/refresh', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} }).then((r) => json<MetaStatus & { started: boolean }>(r))
}
