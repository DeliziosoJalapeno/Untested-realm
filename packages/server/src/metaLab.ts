// The Meta Lab tab: metagame analysis for tournament preparation (packages/meta), served by the game
// server so it lives at /meta on the same site as the game.
//
//   GET  /api/meta/report    the full report (projected field, holes, matchups, cards, prep), cached JSON
//   GET  /api/meta/status    when the data was last refreshed and whether a refresh is running
//   POST /api/meta/evaluate  { deck } → that deck priced against the projected field
//   POST /api/meta/refresh   admin only: refresh from the online sources now
//
// Data starts from the snapshot committed in packages/meta/data/store.json. When it is more than a day
// old, the next request starts a background refresh from sorcerycard.io (polite, cached, incremental).
//   META_LAB_SYNC=off|on     pull new results (default: on in production, off in development)
//   META_LAB_STORE           where refreshed data is kept across restarts (default: next to SORCERY_DB)
//   META_CACHE_DIR           the HTTP cache (default: the OS temp folder on the server)
//   META_LAB_PSO_URL         where to look for a newer psoStats.json (default: main on GitHub; "off": disk only).
//                            Meta Lab never calls PSO: it ingests what Realmforge's PSO workflow commits.
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { MetaService } from '@sorcery/meta'

const syncOn = (process.env.META_LAB_SYNC ?? (process.env.NODE_ENV === 'production' ? 'on' : 'off')) !== 'off'
const persistPath = process.env.META_LAB_STORE || (process.env.SORCERY_DB ? join(dirname(process.env.SORCERY_DB), 'meta-store.json') : undefined)

let service: InstanceType<typeof MetaService> | null = null
function meta(): InstanceType<typeof MetaService> {
  process.env.META_CACHE_DIR ||= join(tmpdir(), 'realmforge-meta-cache')
  const psoUrl = process.env.META_LAB_PSO_URL === 'off' ? null : process.env.META_LAB_PSO_URL || undefined
  service ??= new MetaService({ sync: syncOn, persistPath, log: (m) => console.log(m), ...(psoUrl !== undefined ? { psoUrl } : {}) })
  return service
}

const MAX_DECK_BYTES = 64 * 1024

function send(req: IncomingMessage, res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}) {
  const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && body.length > 2048
  const out = gzip ? gzipSync(body) : body
  res.writeHead(status, { 'content-type': 'application/json', ...(gzip ? { 'content-encoding': 'gzip', vary: 'accept-encoding' } : {}), ...extra })
  res.end(out)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_DECK_BYTES) { reject(new Error('Payload too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** Handles /api/meta/*; returns false for any other path. `isAdmin` is only consulted for /refresh. */
export async function handleMetaApi(req: IncomingMessage, res: ServerResponse, path: string, isAdmin: () => boolean): Promise<boolean> {
  if (!path.startsWith('/api/meta/')) return false
  const method = req.method ?? 'GET'
  if (path === '/api/meta/report' && method === 'GET') {
    const { json, etag } = meta().current()
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); res.end(); return true }
    send(req, res, 200, json, { etag, 'cache-control': 'no-cache' })
    return true
  }
  if (path === '/api/meta/status' && method === 'GET') {
    send(req, res, 200, JSON.stringify(meta().status()))
    return true
  }
  if (path === '/api/meta/evaluate' && method === 'POST') {
    try {
      const { deck } = JSON.parse(await readBody(req)) as { deck?: { name?: string; avatar?: string; spellbook?: Record<string, number>; atlas?: Record<string, number> } }
      if (!deck || typeof deck.avatar !== 'string' || typeof deck.spellbook !== 'object' || typeof deck.atlas !== 'object') {
        send(req, res, 400, JSON.stringify({ error: 'Send { deck } with an avatar, spellbook and atlas.' }))
        return true
      }
      const clean = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).filter(([k, v]) => typeof k === 'string' && k.length < 80 && Number.isInteger(v) && v > 0 && v < 100).slice(0, 200))
      const result = meta().evaluate({ name: String(deck.name ?? 'Your deck').slice(0, 80), avatar: deck.avatar.slice(0, 80), spellbook: clean(deck.spellbook), atlas: clean(deck.atlas) })
      send(req, res, 200, JSON.stringify(result))
    } catch (e) {
      const msg = (e as Error)?.message ?? 'Bad request'
      send(req, res, msg === 'Payload too large' ? 413 : 400, JSON.stringify({ error: msg }))
    }
    return true
  }
  if (path === '/api/meta/refresh' && method === 'POST') {
    if (!isAdmin()) { send(req, res, 403, JSON.stringify({ error: 'Admins only.' })); return true }
    const started = meta().refreshIfStale(true)
    send(req, res, 200, JSON.stringify({ started, ...meta().status() }))
    return true
  }
  send(req, res, 404, JSON.stringify({ error: 'Not found' }))
  return true
}
