// Just enough HTML handling for the pages we read. The sites we scrape render server-side with stable
// markup, and the parts we depend on are few (a JSON <script>, a results <table>, <article> cards), so a
// small tolerant extractor beats pulling in a DOM library.

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return NAMED[e.toLowerCase()] ?? m
  })
}

/** Visible text of an HTML fragment: scripts/styles dropped, tags removed, whitespace collapsed. */
export function textOf(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

/** Inner HTML of every element with this tag name (non-nested occurrences — fine for tr/td/article). */
export function elements(html: string, tag: string): string[] {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi')
  return [...html.matchAll(re)].map((m) => m[1])
}

/** The text content of a `<script id="…">` (JSON payloads embedded in a page). */
export function scriptById(html: string, id: string): string | null {
  const re = new RegExp(`<script[^>]*\\bid=["']${id}["'][^>]*>([\\s\\S]*?)<\\/script>`, 'i')
  return html.match(re)?.[1] ?? null
}

export function hrefs(html: string): string[] {
  return [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]))
}

export function metaContent(html: string, key: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${key.replace(/[.:]/g, '\\$&')}["'][^>]*content=["']([^"']*)["']`, 'i')
  const m = html.match(re)
  return m ? decodeEntities(m[1]) : null
}
