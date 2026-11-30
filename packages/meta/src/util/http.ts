// Polite fetching: one request at a time per host with a gap between them, an honest User-Agent, and
// an on-disk cache so a daily sync only downloads what is new. Decklists and finished events don't
// change, so their pages are cached indefinitely; index pages (listings, sitemaps) expire quickly.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// META_CACHE_DIR moves it (the hosted server runs as a user that can't write inside the app folder).
// Read on each use, so a host can set it after this module has loaded.
export const cacheDir = (): string => process.env.META_CACHE_DIR || resolve(import.meta.dirname, '../../../../.cache/meta')
const UA = 'UntestedRealm-MetaLab/0.1 (+https://github.com/BarelyCoded/Untested-realm; metagame research)'

export interface FetchOptions {
  /** max age in hours of a cached copy; Infinity = never refetch; 0 = always refetch */
  maxAgeHours?: number
  /** gap between requests to the same host, ms */
  gapMs?: number
  headers?: Record<string, string>
}

const lastHit = new Map<string, number>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export let offline = false
export function setOffline(v: boolean) { offline = v }

function cachePath(url: string): string {
  const h = createHash('sha1').update(url).digest('hex').slice(0, 20)
  const host = new URL(url).hostname
  return join(cacheDir(), host, h + '.txt')
}

export class HttpError extends Error {
  constructor(public status: number, public url: string) { super(`HTTP ${status} for ${url}`) }
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  const { maxAgeHours = 12, gapMs = 1200, headers = {} } = opts
  const file = cachePath(url)
  if (existsSync(file)) {
    const ageH = (Date.now() - statSync(file).mtimeMs) / 3.6e6
    if (offline || ageH <= maxAgeHours) return readFileSync(file, 'utf8')
  }
  if (offline) throw new Error(`offline and not cached: ${url}`)
  const host = new URL(url).hostname
  const wait = (lastHit.get(host) ?? 0) + gapMs - Date.now()
  if (wait > 0) await sleep(wait)
  for (let attempt = 0; ; attempt++) {
    lastHit.set(host, Date.now())
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json;q=0.9,*/*;q=0.8', ...headers } })
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const ra = Number(res.headers.get('retry-after'))
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : 2000 * 2 ** attempt)
      continue
    }
    if (!res.ok) throw new HttpError(res.status, url)
    const body = await res.text()
    try { mkdirSync(join(cacheDir(), host), { recursive: true }); writeFileSync(file, body) } catch { /* cache is an optimisation: a read-only disk just means refetching */ }
    return body
  }
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOptions = {}): Promise<T> {
  return JSON.parse(await fetchText(url, { ...opts, headers: { accept: 'application/json', ...opts.headers } })) as T
}
