// Play Sorcery Online statistics, fetched by the hosted server at most once a day.
// playsorceryonline.com sits behind Cloudflare, which challenges GitHub's Actions runners, so the fetch
// happens here (the host holds the key) and the raw answers are committed to the archive branch under
// pso/. The "PSO stats" workflow on main turns them into packages/shared/src/cards/psoStats.json
// (scripts/pso_sync.ts --from) and commits that, which redeploys the site. Nothing here runs at play time.
//
// PSO's rules (https://realmdraft.net/analytics-developers): ask /releases first and download the
// analytics only when `releasedThrough` changes; send If-None-Match with the saved ETags; on 429 wait
// Retry-After once; on 5xx stop and try again another day. The day's check is recorded in
// pso/state.json on the archive branch, so restarts and deploys don't add calls.
//
//   PSO_API_KEY          the key (off without it). Never logged or written anywhere.
//   GAME_ARCHIVE_TOKEN   where the answers are kept (off without it): see gameArchive.ts
import { psoInfo } from '@sorcery/shared'
import { branch, ensureBranch, gh, hostedArchiveOn, type Fetch } from './gameArchive'

const BASE = 'https://playsorceryonline.com/api/v1'
const FORMAT = 'constructed'
const DAY_MS = 20 * 60 * 60 * 1000 // "once a day", with room for the hour the server sleeps or restarts
const FILES = ['releases', 'cards', 'meta', 'sites'] as const
type FileName = (typeof FILES)[number]
const PATHS: Record<FileName, string> = {
  releases: '/releases',
  cards: `/analytics/cards?format=${FORMAT}`,
  meta: `/analytics/meta?format=${FORMAT}`,
  sites: `/analytics/site-openings?format=${FORMAT}`,
}

export interface PsoState {
  lastChecked?: string
  result?: string
  releasedThrough?: string
  nextReleaseAt?: string
  etags?: Partial<Record<FileName, string>>
}

export const psoFetchOn = (): boolean => !!process.env.PSO_API_KEY && hostedArchiveOn()

type Res = { ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }
type PsoFetch = (url: string, init?: Record<string, unknown>) => Promise<Res>

async function pso(f: PsoFetch, path: string, etag: string | undefined, wait: (ms: number) => Promise<void>): Promise<{ status: number; body: string; etag: string }> {
  for (let attempt = 0; ; attempt++) {
    const res = await f(BASE + path, {
      headers: { 'x-pso-api-key': process.env.PSO_API_KEY ?? '', 'user-agent': 'Realmforge (Sorcery simulator), daily stats check', ...(etag ? { 'if-none-match': etag } : {}) },
      signal: AbortSignal.timeout(30_000),
    })
    if (res.status === 429 && attempt === 0) {
      await wait(Math.min(120, Number(res.headers.get('retry-after') ?? 30)) * 1000)
      continue
    }
    if (res.status === 304) return { status: 304, body: '', etag: etag ?? '' }
    if (!res.ok) {
      const challenged = res.headers.get('cf-mitigated') === 'challenge' || /Just a moment/i.test((await res.text()).slice(0, 400))
      throw new Error(`${path.split('?')[0]}: HTTP ${res.status}${challenged ? ' (Cloudflare challenge)' : ''}`)
    }
    return { status: res.status, body: await res.text(), etag: res.headers.get('etag') ?? '' }
  }
}

async function readState(f: Fetch): Promise<PsoState | null> {
  const r = await gh(f, 'GET', `/contents/pso/state.json?ref=${encodeURIComponent(branch())}`)
  if (r.status === 404) return null
  if (r.status !== 200 || typeof r.data?.content !== 'string') throw new Error(`GitHub ${r.status} reading pso/state.json`)
  return JSON.parse(Buffer.from(r.data.content, 'base64').toString('utf8'))
}

/** one commit holding every file, so the archive branch never has half a release */
async function commitFiles(f: Fetch, files: Record<string, string>, message: string): Promise<void> {
  await ensureBranch(f)
  for (let attempt = 0; ; attempt++) {
    const ref = await gh(f, 'GET', `/git/ref/heads/${branch()}`)
    const head = ref.data?.object?.sha
    const commit = await gh(f, 'GET', `/git/commits/${head}`)
    if (ref.status !== 200 || commit.status !== 200) throw new Error(`GitHub ${ref.status}/${commit.status} reading the archive branch`)
    const tree: { path: string; mode: string; type: string; sha: string }[] = []
    for (const [path, content] of Object.entries(files)) {
      const blob = await gh(f, 'POST', '/git/blobs', { content, encoding: 'utf-8' })
      if (blob.status !== 201) throw new Error(`GitHub ${blob.status} saving ${path}`)
      tree.push({ path, mode: '100644', type: 'blob', sha: blob.data.sha })
    }
    const t = await gh(f, 'POST', '/git/trees', { base_tree: commit.data.tree.sha, tree })
    const c = t.status === 201 ? await gh(f, 'POST', '/git/commits', { message, tree: t.data.sha, parents: [head] }) : t
    if (c.status !== 201) throw new Error(`GitHub ${c.status} committing the stats`)
    const moved = await gh(f, 'PATCH', `/git/refs/heads/${branch()}`, { sha: c.data.sha })
    if (moved.status === 200) return
    if (moved.status === 422 && attempt < 2) continue // a game was saved meanwhile: build on the new head
    throw new Error(`GitHub ${moved.status} moving the archive branch`)
  }
}

let running = false
let last: PsoState = {}
export const psoFetchStatus = (): PsoState => ({ lastChecked: last.lastChecked, result: last.result, releasedThrough: last.releasedThrough, nextReleaseAt: last.nextReleaseAt })

/** The day's check. Returns what happened, in a few words (also written to pso/state.json). */
export async function checkPso(
  opts: { now?: () => number; ghFetch?: Fetch; psoFetch?: PsoFetch; wait?: (ms: number) => Promise<void>; force?: boolean } = {},
): Promise<string> {
  if (!psoFetchOn() || running) return 'off'
  running = true
  const now = opts.now ?? Date.now
  const ghf = opts.ghFetch ?? (fetch as unknown as Fetch)
  const pf = opts.psoFetch ?? (fetch as unknown as PsoFetch)
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  try {
    const state: PsoState = (await readState(ghf)) ?? {}
    // a snapshot pulled another way (scripts/pso_sync.ts by hand) may be newer than the last check here
    if (!state.releasedThrough || psoInfo.releasedThrough > state.releasedThrough) state.releasedThrough = psoInfo.releasedThrough
    last = state
    if (!opts.force && state.lastChecked && now() - Date.parse(state.lastChecked) < DAY_MS) return 'checked already today'
    const next: PsoState = { ...state, lastChecked: new Date(now()).toISOString(), etags: { ...state.etags } }
    const files: Record<string, string> = {}
    try {
      const rel = await pso(pf, PATHS.releases, state.etags?.releases, wait)
      const body = rel.status === 304 ? null : JSON.parse(rel.body)
      if (rel.etag) next.etags!.releases = rel.etag
      if (body?.nextReleaseAt) next.nextReleaseAt = body.nextReleaseAt
      if (!body || body.releasedThrough === state.releasedThrough) {
        next.result = `up to date (released through ${state.releasedThrough})`
      } else {
        const got: Partial<Record<FileName, { status: number; body: string; etag: string }>> = { releases: rel }
        for (const k of FILES) if (k !== 'releases') got[k] = await pso(pf, PATHS[k], state.etags?.[k], wait)
        if (FILES.some((k) => got[k]!.status === 304)) {
          next.result = `release ${body.releasedThrough} came with no new data (304)`
        } else {
          for (const k of FILES) { files[`pso/${k}.json`] = got[k]!.body; if (got[k]!.etag) next.etags![k] = got[k]!.etag }
          next.result = `new release: through ${body.releasedThrough}`
        }
        next.releasedThrough = body.releasedThrough
      }
    } catch (e) {
      next.result = `failed: ${String((e as Error)?.message ?? e).slice(0, 200)}` // 5xx, a challenge, a timeout: try again tomorrow
    }
    files['pso/state.json'] = JSON.stringify(next, null, 1) + '\n'
    await commitFiles(ghf, files, Object.keys(files).length > 1 ? `PSO stats: released through ${next.releasedThrough}` : `PSO check: ${next.result}`)
    last = next
    console.log(`[pso] ${next.result}`)
    return next.result!
  } catch (e) {
    const msg = `failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`
    last = { ...last, result: msg }
    console.log(`[pso] ${msg}`)
    return msg
  } finally {
    running = false
  }
}

/** a first look a little after start (Render's free plan sleeps, so a long timer alone could miss days),
 *  then every few hours; each look calls PSO only when a day has passed since the last recorded check */
export function startPsoFetch(): void {
  if (!psoFetchOn()) return
  setTimeout(() => void checkPso(), 90_000).unref?.()
  setInterval(() => void checkPso(), 4 * 60 * 60 * 1000).unref?.()
}

/** for tests */
export function resetPsoFetch(): void { running = false; last = {} }
