// The dashboard: a single self-contained HTML file (no network, no libraries), regenerated on every
// report so it can be committed, attached to a message, or opened from disk.
import type { Report } from './build'
import { ordinal } from '../analysis/holes'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const sgn = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`

const KIND: Record<string, [string, string]> = {
  'soft-axis': ['Field weakness', 'crit'], 'open-lane': ['Open lane', 'good'], 'sleeper-archetype': ['Sleeper deck', 'good'],
  overperformer: ['Overperformer', 'warn'], 'hype-trap': ['Hype trap', 'warn'], 'counter-pick': ['Counter-pick', 'good'],
  'sleeper-card': ['Sleeper card', 'info'], 'rising-tech': ['Rising tech', 'warn'],
}

const ELEMENT_COLOR: Record<string, string> = { air: 'var(--air)', earth: 'var(--earth)', fire: 'var(--fire)', water: 'var(--water)' }
const pips = (els: string[]) => els.map((e) => `<i class="pip" style="background:${ELEMENT_COLOR[e] ?? 'var(--muted)'}" title="${esc(e)}"></i>`).join('')

function bar(x: number, max: number) {
  const w = max > 0 ? Math.max(1, (x / max) * 100) : 0
  return `<span class="bar"><span style="width:${w.toFixed(1)}%"></span></span>`
}

function heat(p: number, n: number) {
  // diverging: below 50% toward --bad, above toward --good; opacity carries confidence
  const d = Math.max(-1, Math.min(1, (p - 0.5) / 0.2))
  const conf = n >= 3 ? 1 : n >= 2 ? 0.75 : 0.45
  const color = d >= 0 ? 'var(--good)' : 'var(--bad)'
  return `background:color-mix(in srgb, ${color} ${Math.round(Math.abs(d) * 55 * conf)}%, transparent)`
}

export function renderHtml(r: Report): string {
  const t = r.totals
  const maxProj = Math.max(...r.archetypes.map((a) => a.projected), 0.01)
  const arch = r.archetypes.slice(0, 20).map((a, i) => `
    <tr>
      <td class="num">${i + 1}</td>
      <td><span class="pips">${pips(a.elements)}</span> ${esc(a.name)}${a.entries ? '' : ' <span class="chip info">online only</span>'}</td>
      <td class="num">${pct(a.projected)} ${bar(a.projected, maxProj)}</td>
      <td class="num">${pct(a.topShare)}</td>
      <td class="num">${pct(a.pointsShare)}</td>
      <td class="num">${a.wins}</td>
      <td class="num ${a.momentum > 0.005 ? 'up' : a.momentum < -0.005 ? 'down' : ''}">${a.momentum ? sgn(a.momentum) : '–'}</td>
      <td class="num">${a.pso?.winRate != null ? `${a.pso.winRate}%<small> · ${a.pso.games.toLocaleString()}</small>` : '–'}</td>
      <td class="num">${pct(a.strength)}</td>
    </tr>`).join('')

  const holes = r.holes.slice(0, 14).map((h) => {
    const [label, cls] = KIND[h.kind] ?? [h.kind, 'info']
    return `<article class="hole ${cls}">
      <header><span class="chip ${cls}">${esc(label)}</span><span class="sev" title="severity">${'●'.repeat(Math.max(1, Math.round(h.severity * 5)))}</span></header>
      <h3>${esc(cap(h.title.replace(/^[^:]+: /, '')))}</h3>
      <p>${esc(h.detail)}</p>
      ${h.evidence.length ? `<ul>${h.evidence.slice(0, 4).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
      ${h.cards?.length ? `<p class="cards">${h.cards.map((c) => `<span class="card" title="${esc(c.note)}">${esc(c.name)}</span>`).join('')}</p>` : ''}
    </article>`
  }).join('')

  const m = r.matrix
  const matrix = `<table class="matrix"><thead><tr><th></th>${m.names.map((n) => `<th><span>${esc(n)}</span></th>`).join('')}</tr></thead><tbody>${m.names.map((n, i) => `<tr><th>${esc(n)}</th>${m.p[i].map((p, j) => i === j ? '<td class="mirror">–</td>' : `<td style="${heat(p, m.real[i][j] >= 3 ? 3 : m.n[i][j] >= 3 ? 2 : 0)}" title="${esc(n)} vs ${esc(m.names[j])}: ${pct(p)} (${m.real[i][j].toFixed(1)} real, ${(m.n[i][j] - m.real[i][j]).toFixed(1)} self-play weighted games)">${Math.round(p * 100)}${m.real[i][j] >= 3 ? '' : m.n[i][j] >= 3 ? '<sup>s</sup>' : '<sup>e</sup>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`

  const ev = r.ev.slice(0, 10).map((e) => `<tr><td>${esc(e.name)}</td><td class="num"><b>${pct(e.ev)}</b></td><td class="num">${pct(e.evidence, 0)}</td><td>${e.best.map((b) => `${esc(b.name)} <small>${pct(b.p, 0)}</small>`).join(', ')}</td><td>${e.worst.map((b) => `${esc(b.name)} <small>${pct(b.p, 0)}</small>`).join(', ')}</td></tr>`).join('')

  const axes = r.axes.map((a) => `<tr><td>${esc(a.label)}</td><td class="num">${pct(a.threatShare)} ${bar(a.threatShare, 1)}</td><td class="num">${a.answersPerDeck.toFixed(1)}</td><td class="num ${a.unprepared >= 0.5 ? 'down' : ''}">${pct(a.unprepared)}</td><td>${a.presenters.slice(0, 3).map((p) => esc(p.name)).join(', ')}</td></tr>`).join('')

  const prep = r.prep.map((p) => `<section class="prep">
    <h3>${esc(p.name)} <small>${esc(p.archetype)}</small></h3>
    <p>Expected win rate against the projected field: <b>${pct(p.ev)}</b> · evidence coverage ${pct(p.evidence, 0)}</p>
    <div class="scroll"><table><thead><tr><th>Test against</th><th class="num">Field</th><th class="num">Est. win</th><th class="num">Real games</th><th class="num">Hours</th><th>Why</th></tr></thead><tbody>
    ${p.testing.map((x) => `<tr><td>${esc(x.opponent)}</td><td class="num">${pct(x.share)}</td><td class="num">${pct(x.p, 0)}</td><td class="num">${x.real.toFixed(0)}</td><td class="num"><b>${x.hours}</b></td><td>${esc(x.why)}</td></tr>`).join('')}
    </tbody></table></div>
    ${p.suggestions.map((s) => `<p class="sugg"><b>${esc(s.label)}</b><br>${s.cards.map((c) => `<span class="card" title="${esc(c.note)}">${esc(c.name)}</span>`).join('')}</p>`).join('')}
  </section>`).join('')

  const rising = r.cards.filter((c) => c.decks >= 3).sort((a, b) => b.delta - a.delta).slice(0, 12)
  const cards = r.cards.slice(0, 40).map((c) => `<tr><td>${esc(c.card)}</td><td>${esc(c.type)}</td><td class="num">${pct(c.adoption)}</td><td class="num">${c.avgCopies.toFixed(1)}</td><td class="num ${c.delta > 0.02 ? 'up' : c.delta < -0.02 ? 'down' : ''}">${c.delta ? sgn(c.delta) : '–'}</td><td class="num">${c.psoImpact ?? '–'}</td><td>${c.archetypes.slice(0, 2).map((a) => esc(a.name)).join(', ')}</td></tr>`).join('')

  const notes = r.archetypes.filter((a) => a.entries > 0).slice(0, 12).map((a) => `<details><summary><span class="pips">${pips(a.elements)}</span> <b>${esc(a.name)}</b> <small>${a.entries} lists · ${a.wins} wins · ${a.top4} top 4${a.bestFinish ? ` · best ${ordinal(a.bestFinish.placement)} at ${esc(a.bestFinish.event)}` : ''}</small></summary>
    ${a.variants.length > 1 ? `<p><b>Variants:</b> ${a.variants.map((v) => `${esc(v.label)} (${v.lists})`).join(' · ')}</p>` : ''}
    <p><b>Core:</b> ${a.core.map((c) => `${c.avg.toFixed(0)} ${esc(c.card)}`).join(', ')}</p>
    ${a.flex.length ? `<p><b>Flex:</b> ${a.flex.map((c) => `${esc(c.card)} <small>${pct(c.rate, 0)}</small>`).join(', ')}</p>` : ''}
    ${a.sampleDeck?.url ? `<p><a href="${esc(a.sampleDeck.url)}">Reference list: ${esc(a.sampleDeck.player)}, ${esc(a.sampleDeck.event)}</a></p>` : ''}
  </details>`).join('')

  const events = r.events.slice(0, 40).map((e) => `<tr><td class="num">${esc(e.date)}</td><td>${e.url ? `<a href="${esc(e.url)}">${esc(e.name)}</a>` : esc(e.name)}</td><td><span class="chip tier">${esc(e.tier)}</span></td><td class="num">${e.players ?? '–'}</td><td class="num">${e.decks}</td></tr>`).join('')

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Meta Lab ${esc(r.asOf)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* layout: summary band, then holes as a card grid, then dense tables — scanned top to bottom */
:root{--bg:#f6f5f2;--panel:#ffffff;--fg:#1d1c1a;--muted:#6b675f;--line:#e3e0d8;--accent:#5b4bb7;
--good:#2f8f5b;--bad:#c2452d;--warn:#b7791f;--info:#3f6fb5;
--air:#9aa7b8;--earth:#8a6d3b;--fire:#d0532b;--water:#2f7fb8;
--display:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;--body:Inter,ui-sans-serif,system-ui,sans-serif;--mono:ui-monospace,"SF Mono",Menlo,monospace}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#15151a;--panel:#1d1d24;--fg:#ecebe6;--muted:#9c98a8;--line:#2e2d38;--accent:#a99cf0;--good:#5cc28b;--bad:#ef7a62;--warn:#e3a94f;--info:#7ea6e6;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#15151a;--panel:#1d1d24;--fg:#ecebe6;--muted:#9c98a8;--line:#2e2d38;--accent:#a99cf0;--good:#5cc28b;--bad:#ef7a62;--warn:#e3a94f;--info:#7ea6e6;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 var(--body);padding-block:24px 64px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
main{max-width:1180px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:28px}
main>*{min-width:0}
h1,h2,h3{font-family:var(--display);text-wrap:balance;margin:0}
h1{font-size:1.9rem}h2{font-size:1.25rem;margin-bottom:10px}h3{font-size:1.02rem}
small,.muted{color:var(--muted)}
a{color:var(--accent)}
.lede{color:var(--muted);max-width:75ch;margin:6px 0 0}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.tile{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.tile b{display:block;font:600 1.5rem var(--display);font-variant-numeric:tabular-nums}
.tile span{color:var(--muted);font-size:.78rem;text-transform:uppercase;letter-spacing:.05em}
.scroll{overflow-x:auto;background:var(--panel);border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-size:.75rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600}
tr:last-child td{border-bottom:0}
.num{text-align:right;white-space:nowrap}
.up{color:var(--good)}.down{color:var(--bad)}
.bar{display:inline-block;width:56px;height:6px;background:var(--line);border-radius:3px;vertical-align:middle;margin-left:6px}
.bar span{display:block;height:100%;background:var(--accent);border-radius:3px}
.pips{display:inline-flex;gap:3px;vertical-align:middle}.pip{display:inline-block;width:9px;height:9px;border-radius:50%}
.chip{display:inline-block;font-size:.7rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border-radius:999px;border:1px solid currentColor}
.chip.crit{color:var(--bad)}.chip.warn{color:var(--warn)}.chip.good{color:var(--good)}.chip.info,.chip.tier{color:var(--info)}
.holes{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.hole{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px;display:grid;gap:6px;align-content:start;min-width:0}
.hole header{display:flex;justify-content:space-between;align-items:center}
.hole p,.hole ul{margin:0}.hole ul{padding-left:18px;color:var(--muted);font-size:.85rem}
.sev{color:var(--muted);font-size:.6rem;letter-spacing:2px}
.card{display:inline-block;margin:2px 4px 2px 0;padding:1px 8px;border:1px solid var(--line);border-radius:4px;font-size:.82rem;background:var(--bg)}
.matrix td{text-align:center;min-width:44px;font-weight:600}
.matrix thead th{height:150px;vertical-align:bottom;padding:4px}
.matrix thead th span{writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap}
.matrix tbody th{white-space:nowrap;text-transform:none;letter-spacing:0;font-size:.85rem;color:var(--fg)}
.matrix sup{color:var(--muted);font-weight:400}
.mirror{color:var(--muted)}
.prep{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px;display:grid;gap:8px}
.prep .scroll{border:0}
details{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px 14px}
details+details{margin-top:8px}summary{cursor:pointer}details p{margin:8px 0 0}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
@media (max-width:760px){.two{grid-template-columns:minmax(0,1fr)}h1{font-size:1.5rem}}
footer{color:var(--muted);font-size:.82rem}
</style></head><body><main>
<header>
  <h1>Meta Lab · ${esc(r.target.name)}</h1>
  <p class="lede">As of ${esc(r.asOf)} · window ${esc(r.window.from)} → ${esc(r.window.to)} · results lose half their weight every ${r.settings.halfLifeDays} days · momentum = share since ${esc(r.recentFrom)} vs before. Projected field blends top-cut presence, full-field presence, Play Sorcery Online share, momentum and article buzz.</p>
</header>
${r.warnings.map((w) => `<p class="chip crit">${esc(w)}</p>`).join('')}
<section class="tiles">
  <div class="tile"><span>Events</span><b>${t.events}</b></div>
  <div class="tile"><span>Decklists</span><b>${t.decks}</b></div>
  <div class="tile"><span>Players reported</span><b>${t.players.toLocaleString()}</b></div>
  <div class="tile"><span>Logged matches</span><b>${t.withMatches}</b></div>
  <div class="tile"><span>Archetypes seen</span><b>${r.archetypes.filter((a) => a.entries).length}</b></div>
  <div class="tile"><span>Recent articles</span><b>${t.articles}</b></div>
</section>
<section><h2>Holes in the meta</h2><div class="holes">${holes || '<p class="muted">Not enough data yet.</p>'}</div></section>
<section><h2>Projected field</h2><div class="scroll"><table><thead><tr><th class="num">#</th><th>Archetype</th><th class="num">Projected</th><th class="num">Top-cut</th><th class="num">Points</th><th class="num">Wins</th><th class="num">Momentum</th><th class="num">PSO win</th><th class="num">Strength</th></tr></thead><tbody>${arch}</tbody></table></div></section>
<section><h2>Best decks against the projected field</h2><div class="scroll"><table><thead><tr><th>Archetype</th><th class="num">Expected win</th><th class="num">Evidence</th><th>Best vs</th><th>Worst vs</th></tr></thead><tbody>${ev}</tbody></table></div>
<p class="muted">Evidence = share of the field where the matchup rests on 3+ weighted real (tournament or testing) games. In the matrix, <sup>s</sup> marks cells resting mostly on engine self-play and <sup>e</sup> marks estimates from overall strength (log5). Unmarked cells have 3+ weighted real games.</p></section>
<section><h2>Matchups</h2><div class="scroll">${matrix}</div></section>
<section><h2>Threats and answers</h2><div class="scroll"><table><thead><tr><th>Threat</th><th class="num">Field presenting</th><th class="num">Answers / deck</th><th class="num">Under-prepared</th><th>Main presenters</th></tr></thead><tbody>${axes}</tbody></table></div></section>
<section><h2>Preparation plan</h2><div style="display:grid;gap:12px">${prep}</div></section>
<section class="two">
  <div style="min-width:0"><h2>Cards</h2><div class="scroll"><table><thead><tr><th>Card</th><th>Type</th><th class="num">In lists</th><th class="num">Copies</th><th class="num">Δ 30d</th><th class="num">PSO impact</th><th>Played by</th></tr></thead><tbody>${cards}</tbody></table></div></div>
  <div style="min-width:0"><h2>Rising</h2><div class="scroll"><table><tbody>${rising.map((c) => `<tr><td>${esc(c.card)}</td><td class="num up">${sgn(c.delta)}</td><td class="num">${pct(c.recent, 0)}</td></tr>`).join('')}</tbody></table></div>
  <h2 style="margin-top:20px">Events</h2><div class="scroll"><table><tbody>${events}</tbody></table></div></div>
</section>
<section><h2>Archetype notes</h2>${notes}</section>
<footer>Sources: ${r.sources.map((s) => `${esc(s.name)} (${esc(s.detail)})`).join(' · ')}. Generated ${esc(r.generatedAt)} by packages/meta.</footer>
</main></body></html>`
}
