// Articles, primers and tournament reports. What players WRITE about leads what they PLAY by a week or
// two, so article buzz is a leading indicator for the projected field. Sources:
//   - sorcerycard.io articles (via its articles sitemap)
//   - any RSS/Atom feeds and individual pages listed in config/sources.json (Substack, blogs, team sites)
// Each article keeps its plain text and the cards/avatars it mentions.
import { allCards } from '../../../shared/src/cards/db'
import { decodeEntities, elements, metaContent, textOf } from '../util/html'
import { fetchText } from '../util/http'
import type { ArticleMention, MetaArticle } from '../types'

const MAX_TEXT = 20000

// Card names that are ordinary English words (or common in non-card contexts) — counted only when written
// in Title Case mid-sentence, and never when they appear as plain lower-case words.
const AMBIGUOUS = new Set(['Flood', 'Bury', 'Swap', 'Shrink', 'Slide', 'Blink', 'Dispel', 'Lance', 'Blaze', 'Boil', 'Rescue', 'Scatter', 'Upwelling', 'Overflow', 'Drown', 'Smite', 'Backstab', 'Infiltrate', 'Toolbox', 'Haystack', 'Mimic', 'Sinkhole', 'Riptide', 'Wildfire', 'Extinguish', 'Displace', 'Telekinesis', 'Craterize', 'Fatality', 'Ghoul', 'Vikings', 'Gigantism', 'Shapeshift', 'Unravel', 'Deliverance', 'Armageddon', 'Blasphemy'])

let matcher: { re: RegExp; canon: Map<string, string>; avatars: Set<string> } | null = null
function getMatcher() {
  if (matcher) return matcher
  const names = allCards.filter((c) => c.name.length >= 4 && !/^\d/.test(c.name)).map((c) => c.name).sort((a, b) => b.length - a.length)
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // case-sensitive, whole-word: "Firebolts" counts, "firebolts of the past" doesn't
  const re = new RegExp(`(?<![\\w'])(${names.map(esc).join('|')})(?![\\w'])`, 'g')
  matcher = { re, canon: new Map(names.map((n) => [n, n])), avatars: new Set(allCards.filter((c) => c.type === 'Avatar').map((c) => c.name)) }
  return matcher
}

export function extractMentions(text: string): ArticleMention[] {
  const { re, avatars } = getMatcher()
  const counts = new Map<string, number>()
  for (const m of text.matchAll(re)) {
    const name = m[1]
    if (AMBIGUOUS.has(name)) {
      // sentence-initial capitals don't count for word-like names
      const before = text.slice(Math.max(0, (m.index ?? 0) - 3), m.index)
      if (/(^|[.!?]\s+|\n)$/.test(before) || (m.index ?? 0) === 0) continue
    }
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, count]) => (avatars.has(name) ? { avatar: name, count } : { card: name, count })).sort((a, b) => b.count - a.count)
}

function articleBody(html: string): string {
  const art = elements(html, 'article').sort((a, b) => b.length - a.length)[0] ?? elements(html, 'main')[0] ?? html
  return textOf(art).slice(0, MAX_TEXT)
}

export async function fetchArticle(url: string, source: string): Promise<MetaArticle | null> {
  const html = await fetchText(url, { maxAgeHours: 24 * 7 })
  const title = metaContent(html, 'og:title') ?? textOf(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? url)
  const date = (metaContent(html, 'article:published_time') ?? html.match(/<time[^>]*datetime="([^"]+)"/i)?.[1] ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const text = articleBody(html)
  return {
    id: `${source}:${url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`, source, url, title: title.trim(),
    author: metaContent(html, 'author') ?? undefined, date, text, mentions: extractMentions(`${title}\n${text}`),
    fetchedAt: new Date().toISOString(),
  }
}

export function parseSitemap(xml: string): { loc: string; lastmod?: string }[] {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
    loc: decodeEntities(m[1].match(/<loc>([^<]+)<\/loc>/)?.[1] ?? '').trim(),
    lastmod: m[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1],
  })).filter((u) => u.loc)
}

export interface FeedItem { url: string; title: string; date?: string; summary?: string }

export function parseFeed(xml: string): FeedItem[] {
  const items = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)].map((m) => m[0])
  return items.map((it) => {
    const link = it.match(/<link>([^<]+)<\/link>/)?.[1] ?? it.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? ''
    const title = textOf((it.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/, '$1'))
    const rawDate = it.match(/<(pubDate|published|updated|dc:date)>([^<]+)<\/\1>/)?.[2]
    const d = rawDate ? new Date(rawDate) : null
    const summary = textOf((it.match(/<(description|summary|content:encoded|content)[^>]*>([\s\S]*?)<\/\1>/)?.[2] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/, '$1'))
    return { url: decodeEntities(link.trim()), title, date: d && !isNaN(+d) ? d.toISOString().slice(0, 10) : undefined, summary }
  }).filter((i) => i.url)
}

export interface ArticleSourceConfig {
  feeds?: { name: string; url: string; /** only keep items whose title/summary mention Sorcery */ filter?: string }[]
  pages?: string[]
}

export async function syncArticles(cfg: ArticleSourceConfig, opts: { since?: string; known?: Set<string>; log?: (m: string) => void; max?: number } = {}) {
  const { since, known = new Set(), log = () => {}, max = 60 } = opts
  const out: MetaArticle[] = []
  const errors: string[] = []
  const want = (date?: string) => !since || !date || date >= since
  // 1. sorcerycard.io
  try {
    const sm = parseSitemap(await fetchText('https://sorcerycard.io/sitemap-articles.xml', { maxAgeHours: 12 }))
    for (const u of sm.filter((u) => want(u.lastmod?.slice(0, 10))).slice(-max)) {
      const id = `sorcerycard:${u.loc.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
      if (known.has(id)) continue
      try { const a = await fetchArticle(u.loc, 'sorcerycard'); if (a) { out.push(a); log(`  article ${a.date} ${a.title}`) } } catch (e) { errors.push(`${u.loc}: ${(e as Error).message}`) }
    }
  } catch (e) { errors.push(`sorcerycard sitemap: ${(e as Error).message}`) }
  // 2. configured feeds
  for (const f of cfg.feeds ?? []) {
    try {
      const items = parseFeed(await fetchText(f.url, { maxAgeHours: 6 }))
      const re = f.filter ? new RegExp(f.filter, 'i') : null
      for (const it of items.filter((i) => want(i.date)).slice(0, max)) {
        if (re && !re.test(`${it.title} ${it.summary ?? ''}`)) continue
        const id = `${f.name}:${it.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
        if (known.has(id)) continue
        try {
          const a = await fetchArticle(it.url, f.name)
          if (a) { out.push(a); log(`  article ${a.date} ${a.title}`) }
          else if (it.date) {
            // page without machine-readable date: fall back to the feed's own fields
            const text = it.summary ?? ''
            out.push({ id, source: f.name, url: it.url, title: it.title, date: it.date, text, mentions: extractMentions(`${it.title}\n${text}`), fetchedAt: new Date().toISOString() })
          }
        } catch (e) { errors.push(`${it.url}: ${(e as Error).message}`) }
      }
    } catch (e) { errors.push(`feed ${f.name}: ${(e as Error).message}`) }
  }
  // 3. individual pages
  for (const url of cfg.pages ?? []) {
    try { const a = await fetchArticle(url, new URL(url).hostname); if (a && !known.has(a.id)) out.push(a) } catch (e) { errors.push(`${url}: ${(e as Error).message}`) }
  }
  return { articles: out, errors }
}
