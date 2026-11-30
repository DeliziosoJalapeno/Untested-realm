// The team brief: what a player reads the night before a testing session. Short sections, numbers with
// their sample sizes, and every claim pointing at its evidence.
import type { Report } from './build'
import { ordinal } from '../analysis/holes'

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`
const sign = (x: number, d = 1) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}`

const KIND_LABEL: Record<string, string> = {
  'soft-axis': 'Field weakness', 'open-lane': 'Open lane', 'sleeper-archetype': 'Sleeper deck', overperformer: 'Overperformer',
  'hype-trap': 'Hype trap', 'counter-pick': 'Counter-pick', 'sleeper-card': 'Sleeper card', 'rising-tech': 'Rising tech',
}

export function renderMarkdown(r: Report): string {
  const L: string[] = []
  const t = r.totals
  L.push(`# Meta brief — ${r.target.name}${r.target.date ? ` (${r.target.date})` : ''}`)
  L.push('')
  L.push(`As of ${r.asOf}. ${t.events} events (${Object.entries(t.byTier).map(([k, v]) => `${v} ${k}`).join(', ')}), ${t.decks} decklists, ${t.players.toLocaleString()} reported players, ${t.withMatches} logged matches, ${t.articles} recent articles. Window ${r.window.from} → ${r.window.to}; results lose half their weight every ${r.settings.halfLifeDays} days; momentum compares results since ${r.recentFrom} with earlier ones.`)
  L.push('')
  for (const w of r.warnings) L.push(`> ⚠ ${w}`)

  L.push('## Projected field')
  L.push('')
  L.push('| # | Archetype | Projected | Top-cut share | Points share | Wins | Momentum | PSO win rate | Strength |')
  L.push('|--:|---|--:|--:|--:|--:|--:|--:|--:|')
  for (const [i, a] of r.archetypes.slice(0, 15).entries()) {
    L.push(`| ${i + 1} | ${a.name} | ${pct(a.projected)} | ${pct(a.topShare)} | ${pct(a.pointsShare)} | ${a.wins} | ${a.momentum ? sign(a.momentum) : '–'} | ${a.pso?.winRate != null ? `${a.pso.winRate}% (${a.pso.games.toLocaleString()})` : '–'} | ${pct(a.strength)} |`)
  }
  L.push('')

  L.push('## Holes in the meta')
  L.push('')
  for (const h of r.holes.slice(0, 12)) {
    const t = h.title.replace(/^[^:]+: /, '')
    L.push(`### ${KIND_LABEL[h.kind] ?? h.kind}: ${t.charAt(0).toUpperCase() + t.slice(1)}`)
    L.push(h.detail)
    if (h.evidence.length) L.push('', ...h.evidence.slice(0, 5).map((e) => `- ${e}`))
    if (h.cards?.length) L.push('', `Cards: ${h.cards.map((c) => `**${c.name}** (${c.note})`).join(' · ')}`)
    L.push('')
  }

  L.push('## Best decks against the projected field')
  L.push('')
  L.push('| Archetype | Expected win rate | Evidence coverage | Best vs | Worst vs |')
  L.push('|---|--:|--:|---|---|')
  for (const e of r.ev.slice(0, 10)) {
    L.push(`| ${e.name} | ${pct(e.ev)} | ${pct(e.evidence, 0)} | ${e.best.map((b) => `${b.name} ${pct(b.p, 0)}`).join(', ')} | ${e.worst.map((b) => `${b.name} ${pct(b.p, 0)}`).join(', ')} |`)
  }
  L.push('')
  L.push('_Evidence coverage = share of the field where the matchup rests on 3+ weighted real (tournament/testing) games, self-play excluded; the rest is a log5 estimate from overall strength. Log testing games and pairings to raise it._')
  L.push('')

  L.push('## Field weaknesses by axis')
  L.push('')
  L.push('| Threat | Field presenting it | Answers per deck | Field under-prepared | Main presenters |')
  L.push('|---|--:|--:|--:|---|')
  for (const a of r.axes) L.push(`| ${a.label} | ${pct(a.threatShare)} | ${a.answersPerDeck.toFixed(1)} | ${pct(a.unprepared)} | ${a.presenters.slice(0, 3).map((p) => p.name).join(', ')} |`)
  L.push('')

  L.push('## Preparation plan')
  L.push('')
  for (const p of r.prep) {
    L.push(`### ${p.name} — ${p.archetype}`)
    L.push(`Expected win rate vs field **${pct(p.ev)}** (evidence coverage ${pct(p.evidence, 0)}).`)
    L.push('')
    L.push('| Test against | Field share | Est. win % | Real games | Hours | Why |')
    L.push('|---|--:|--:|--:|--:|---|')
    for (const x of p.testing) L.push(`| ${x.opponent} | ${pct(x.share)} | ${pct(x.p, 0)} | ${x.real.toFixed(0)} | ${x.hours} | ${x.why} |`)
    for (const s of p.suggestions) L.push('', `- **${s.label}** → ${s.cards.map((c) => `${c.name} (${c.note})`).join(', ')}`)
    L.push('')
  }

  L.push('## Card trends')
  L.push('')
  const rising = r.cards.filter((c) => c.decks >= 3).sort((a, b) => b.delta - a.delta).slice(0, 10)
  const falling = r.cards.filter((c) => c.decks >= 3).sort((a, b) => a.delta - b.delta).slice(0, 6)
  L.push('**Rising:** ' + rising.map((c) => `${c.card} ${sign(c.delta, 0)}`).join(', '))
  L.push('')
  L.push('**Falling:** ' + falling.map((c) => `${c.card} ${sign(c.delta, 0)}`).join(', '))
  L.push('')
  L.push('**Most played:** ' + r.cards.filter((c) => c.type !== 'Site').slice(0, 15).map((c) => `${c.card} ${pct(c.adoption, 0)}`).join(', '))
  L.push('')

  L.push('## Archetype notes')
  L.push('')
  for (const a of r.archetypes.filter((x) => x.entries > 0).slice(0, 10)) {
    L.push(`### ${a.name}`)
    L.push(`${a.entries} lists from ${a.events} events; ${a.wins} wins, ${a.top4} top 4s.${a.bestFinish ? ` Best: ${ordinal(a.bestFinish.placement)} at ${a.bestFinish.event} (${a.bestFinish.date}).` : ''}${a.sampleDeck?.url ? ` Reference list: [${a.sampleDeck.player}, ${a.sampleDeck.event}](${a.sampleDeck.url}).` : ''}`)
    if (a.variants.length > 1) L.push(`Variants: ${a.variants.map((v) => `${v.label} (${v.lists})`).join('; ')}.`)
    L.push(`Core: ${a.core.map((c) => `${c.avg.toFixed(0)} ${c.card}`).join(', ')}.`)
    if (a.flex.length) L.push(`Flex: ${a.flex.map((c) => `${c.card} ${pct(c.rate, 0)}`).join(', ')}.`)
    L.push('')
  }

  L.push('## Sources')
  L.push('')
  for (const s of r.sources) L.push(`- **${s.name}** — ${s.detail}`)
  L.push('')
  return L.join('\n')
}
