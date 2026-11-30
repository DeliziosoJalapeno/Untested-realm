import { useEffect, useMemo, useState } from 'react'
import type { DeckList } from '@sorcery/shared'
import { featuredDecks } from '@sorcery/shared'
import * as auth from '../auth'
import TestingLogTab from './TestingLogTab'
import {
  evaluateDeck, fetchMetaReport, fetchMetaStatus, refreshMeta,
  type MetaEvaluation, type MetaHole, type MetaReport, type MetaStatus, type MetaTesting,
} from '../metaReport'

/** Meta Lab: tournament metagame analysis for event preparation (packages/meta, served by the server
 *  at /api/meta). Its own page of Realmforge, reachable from Home and directly at /meta so a team can
 *  keep it open in a separate browser tab. Sub-tabs live in the hash (/meta#matchups). */

type Tab = 'overview' | 'matchups' | 'cards' | 'prep' | 'testing' | 'events'
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'matchups', label: 'Matchups' },
  { id: 'cards', label: 'Cards' },
  { id: 'prep', label: 'Prep' },
  { id: 'testing', label: 'Testing' },
  { id: 'events', label: 'Events & sources' },
]

const KIND: Record<MetaHole['kind'], [string, string]> = {
  'soft-axis': ['Field weakness', 'crit'], 'open-lane': ['Open lane', 'good'], 'sleeper-archetype': ['Sleeper deck', 'good'],
  overperformer: ['Overperformer', 'warn'], 'hype-trap': ['Hype trap', 'warn'], 'counter-pick': ['Counter-pick', 'good'],
  'sleeper-card': ['Sleeper card', 'info'], 'rising-tech': ['Rising tech', 'warn'],
}

const pct = (x: number | null | undefined, d = 1) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`)
const pts = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const day = (iso: string) => new Date(iso + (iso.length === 10 ? 'T00:00:00Z' : '')).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const ordinal = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]) }

function Pips({ elements }: { elements: string[] }) {
  return <span className="ml-pips">{elements.map((e) => <i key={e} className={`ml-pip ${e}`} title={e} />)}</span>
}

function Bar({ value, max, tone = '' }: { value: number; max: number; tone?: string }) {
  return <span className={`ml-bar ${tone}`}><span style={{ width: `${Math.max(1, (value / (max || 1)) * 100)}%` }} /></span>
}

function winTone(p: number) { return p >= 0.55 ? 'ml-good' : p <= 0.45 ? 'ml-bad' : '' }

export default function MetaLabPage({ onBack, decks }: { onBack: () => void; decks: DeckList[] }) {
  const [report, setReport] = useState<MetaReport | null>(null)
  const [status, setStatus] = useState<MetaStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  // the decks you can test or price: your own, then Realmforge's featured lists
  const options = useMemo(() => [
    ...decks.map((d, i) => ({ id: `mine-${i}`, label: d.name, group: 'Your decks', deck: d })),
    ...featuredDecks.map((d, i) => ({ id: `feat-${i}`, label: d.name, group: 'Featured decks', deck: d })),
  ], [decks])
  const [tab, setTab] = useState<Tab>(() => (TABS.some((t) => '#' + t.id === location.hash) ? (location.hash.slice(1) as Tab) : 'overview'))

  async function load() {
    try {
      const [r, s] = await Promise.all([fetchMetaReport(), fetchMetaStatus().catch(() => null)])
      setReport(r); setStatus(s); setError(null)
    } catch (e: any) { setError(e?.message ?? 'Could not load the Meta Lab report.') }
  }
  useEffect(() => { void load() }, [])
  // a refresh started by this visit: look again when it is done
  useEffect(() => {
    if (!status?.syncing) return
    const t = setInterval(async () => {
      const s = await fetchMetaStatus().catch(() => null)
      if (s && !s.syncing) { clearInterval(t); void load() } else if (s) setStatus(s)
    }, 15000)
    return () => clearInterval(t)
  }, [status?.syncing])
  useEffect(() => {
    const onHash = () => { const h = location.hash.slice(1) as Tab; if (TABS.some((t) => t.id === h)) setTab(h) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const go = (t: Tab) => { setTab(t); history.replaceState(null, '', `/meta#${t}`) }

  return (
    <div className="deckbuilder ml">
      <div className="db-toolbar">
        <button onClick={onBack}>← Back</button>
        <b>📊 Meta Lab</b>
        <span className="jp-hint">Tournament metagame and preparation{report ? ` · ${report.target.name}` : ''}</span>
        <span className="spacer" />
        <a className="ml-newtab" href="/meta" target="_blank" rel="noopener">Open in new tab ↗</a>
      </div>
      <nav className="ml-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'selected' : ''} onClick={() => go(t.id)}>{t.label}</button>
        ))}
      </nav>
      {error && <div className="toast error" style={{ position: 'static', margin: '8px 0' }}>{error}</div>}
      {!report && !error && <p className="ml-muted">Loading the metagame…</p>}
      {report && (
        <>
          {report.warnings.length > 0 && (
            <div className="ml-warn" role="status">
              {report.warnings.map((w) => <p key={w}>⚠ {w}</p>)}
            </div>
          )}
          <Freshness report={report} status={status} onRefreshed={setStatus} />
          {tab === 'overview' && <Overview r={report} />}
          {tab === 'matchups' && <Matchups r={report} />}
          {tab === 'cards' && <Cards r={report} />}
          {tab === 'prep' && <Prep r={report} options={options} />}
          {tab === 'testing' && <TestingLogTab r={report} options={options} />}
          {tab === 'events' && <Events r={report} status={status} />}
        </>
      )}
    </div>
  )
}

function Freshness({ report, status, onRefreshed }: { report: MetaReport; status: MetaStatus | null; onRefreshed: (s: MetaStatus) => void }) {
  const newest = report.events[0]?.date
  const [busy, setBusy] = useState(false)
  return (
    <p className="ml-fresh">
      {report.totals.events} events · {report.totals.decks} decklists · {report.totals.players.toLocaleString()} players reported
      {newest && <> · newest result {day(newest)}</>}
      {status?.lastSync && <> · checked {new Date(status.lastSync).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</>}
      {report.freshness && <> · PSO release through {day(report.freshness.psoReleasedThrough)}</>}
      {status?.syncing && <> · <b>checking for new results…</b></>}
      {auth.isAdminUser() && status?.syncEnabled && !status.syncing && (
        <button disabled={busy} onClick={async () => { setBusy(true); try { onRefreshed(await refreshMeta(auth.getToken())) } finally { setBusy(false) } }}>Refresh now</button>
      )}
    </p>
  )
}

function Overview({ r }: { r: MetaReport }) {
  const lead = r.archetypes[0]
  const best = r.ev[0]
  const max = Math.max(...r.archetypes.slice(0, 14).map((a) => Math.max(a.projected, a.topShare)))
  return (
    <div className="ml-grid">
      <section className="ml-lede">
        {lead && <p><b>{lead.name}</b> leads the projected field at <b>{pct(lead.projected)}</b>{lead.momentum > 0.01 ? <> and {r.freshness?.eventsStale ? 'was' : 'is'} still rising ({pts(lead.momentum)} pts){r.freshness?.eventsStale && r.freshness.newestEvent ? <> as of {day(r.freshness.newestEvent)}</> : null}</> : null}.
          {best && <> Against that field, <b>{best.name}</b> has the best expected win rate ({pct(best.ev)}).</>}
          {r.totals.withMatches === 0 && <> No real games are logged yet, so matchup numbers are estimates from overall strength and engine self-play.</>}</p>}
      </section>

      <section>
        <h3>Holes in the meta</h3>
        <div className="ml-holes">
          {r.holes.slice(0, 12).map((h, i) => {
            const [label, tone] = KIND[h.kind] ?? [h.kind, 'info']
            return (
              <article key={i} className="ml-hole">
                <header><span className={`ml-chip ${tone}`}>{label}</span><span className="ml-sev" title="How much this should change your preparation">{'●'.repeat(Math.max(1, Math.round(h.severity * 5)))}</span></header>
                <h4>{cap(h.title.replace(/^[^:]+: /, ''))}</h4>
                <p>{h.detail}</p>
                {h.evidence.length > 0 && <ul>{h.evidence.slice(0, 4).map((e, j) => <li key={j}>{e}</li>)}</ul>}
                {h.cards && h.cards.length > 0 && <div className="ml-cards">{h.cards.map((c) => <span key={c.name} className="ml-card" title={c.note}>{c.name}</span>)}</div>}
              </article>
            )
          })}
        </div>
      </section>

      <section>
        <h3>Projected field</h3>
        <p className="ml-muted">Projected share blends top-cut presence (recent and premier events count more), Play Sorcery Online share and momentum. Points share above top-cut share means the deck wins the top cuts it reaches.</p>
        <div className="ml-scroll">
          <table className="ml-table">
            <thead><tr><th>Archetype</th><th className="r">Projected</th><th className="r">Top-cut</th><th className="r">Points</th><th className="r">Wins</th><th className="r">Momentum</th><th className="r">PSO win</th><th className="r">Strength</th></tr></thead>
            <tbody>
              {r.archetypes.slice(0, 16).map((a) => (
                <tr key={a.key}>
                  <td><Pips elements={a.elements} /> {a.name}{a.entries === 0 && <span className="ml-chip info small">online only</span>}</td>
                  <td className="r">{pct(a.projected)} <Bar value={a.projected} max={max} /></td>
                  <td className="r">{pct(a.topShare)}</td>
                  <td className="r">{pct(a.pointsShare)}</td>
                  <td className="r">{a.wins}</td>
                  <td className={`r ${a.momentum > 0.005 ? 'ml-good' : a.momentum < -0.005 ? 'ml-bad' : ''}`}>{a.momentum ? pts(a.momentum) : '–'}</td>
                  <td className="r">{a.pso?.winRate != null ? <>{a.pso.winRate}% <small>{a.pso.games.toLocaleString()}</small></> : '–'}</td>
                  <td className="r">{pct(a.strength)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3>Threats and answers</h3>
        <p className="ml-muted">How much of the projected field presents each kind of threat, and how much of the field is short of answers to it.</p>
        <div className="ml-scroll">
          <table className="ml-table">
            <thead><tr><th>Threat</th><th className="r">Field presenting</th><th className="r">Answers / deck</th><th className="r">Under-prepared</th><th>Main presenters</th></tr></thead>
            <tbody>
              {r.axes.map((a) => (
                <tr key={a.threat}>
                  <td>{a.label}</td>
                  <td className="r">{pct(a.threatShare)} <Bar value={a.threatShare} max={1} /></td>
                  <td className="r">{a.answersPerDeck.toFixed(1)}</td>
                  <td className={`r ${a.unprepared >= 0.5 ? 'ml-bad' : ''}`}>{pct(a.unprepared)}</td>
                  <td>{a.presenters.slice(0, 3).map((p) => p.name).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Matchups({ r }: { r: MetaReport }) {
  const m = r.matrix
  return (
    <div className="ml-grid">
      <section>
        <h3>Best decks against the projected field</h3>
        <div className="ml-scroll">
          <table className="ml-table">
            <thead><tr><th>Archetype</th><th className="r">Expected win</th><th className="r">Evidence</th><th>Best against</th><th>Worst against</th></tr></thead>
            <tbody>
              {r.ev.slice(0, 12).map((e) => (
                <tr key={e.key}>
                  <td>{e.name}</td>
                  <td className={`r ${winTone(e.ev)}`}><b>{pct(e.ev)}</b></td>
                  <td className="r">{pct(e.evidence, 0)}</td>
                  <td>{e.best.map((b) => `${b.name} ${pct(b.p, 0)}`).join(', ')}</td>
                  <td>{e.worst.map((b) => `${b.name} ${pct(b.p, 0)}`).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ml-muted">Evidence is the share of the field where the matchup rests on 3+ real (tournament or testing) games.</p>
      </section>
      <section>
        <h3>Matchup matrix</h3>
        <p className="ml-muted">The row deck's win rate against the column deck. <sup>s</sup> rests mostly on engine self-play (bots, weighted low). <sup>e</sup> is an estimate from both decks' overall strength. Unmarked cells have 3+ real games.</p>
        <div className="ml-scroll">
          <table className="ml-matrix">
            <thead><tr><th />{m.names.map((n) => <th key={n} className="col"><span>{n}</span></th>)}</tr></thead>
            <tbody>
              {m.names.map((a, i) => (
                <tr key={a}>
                  <th className="rowh">{a}</th>
                  {m.names.map((b, j) => {
                    if (i === j) return <td key={b} className="mirror">–</td>
                    const p = m.p[i][j], real = m.real[i][j], sim = m.n[i][j] - real
                    const d = Math.max(-1, Math.min(1, (p - 0.5) / 0.2)), conf = real >= 3 ? 1 : sim >= 3 ? 0.7 : 0.4
                    const bg = `rgba(${d >= 0 ? '86, 190, 128' : '226, 104, 88'}, ${(Math.abs(d) * 0.55 * conf).toFixed(2)})`
                    return (
                      <td key={b} style={{ background: bg }} title={`${a} vs ${b}: ${pct(p)} · ${real.toFixed(1)} real, ${sim.toFixed(1)} self-play weighted games`}>
                        {Math.round(p * 100)}{real < 3 && <sup>{sim >= 3 ? 's' : 'e'}</sup>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Cards({ r }: { r: MetaReport }) {
  const withData = r.cards.filter((c) => c.decks >= 3)
  const rising = [...withData].sort((a, b) => b.delta - a.delta).slice(0, 12)
  const falling = [...withData].sort((a, b) => a.delta - b.delta).slice(0, 8)
  const maxD = Math.max(...rising.map((c) => c.delta), ...falling.map((c) => -c.delta), 0.01)
  const [arch, setArch] = useState(r.archetypes.find((a) => a.entries > 0)?.key ?? '')
  const a = r.archetypes.find((x) => x.key === arch)
  return (
    <div className="ml-grid">
      <section className="ml-two">
        <div>
          <h3>Rising since {day(r.recentFrom)}</h3>
          {rising.map((c) => (
            <div key={c.card} className="ml-trend" title={`${pct(c.earlier, 0)} → ${pct(c.recent, 0)} of lists · ${c.archetypes.slice(0, 2).map((x) => x.name).join(', ')}`}>
              <span>{c.card}</span><Bar value={c.delta} max={maxD} tone="up" /><b className="ml-good">{pts(c.delta)}</b>
            </div>
          ))}
        </div>
        <div>
          <h3>Falling</h3>
          {falling.map((c) => (
            <div key={c.card} className="ml-trend" title={`${pct(c.earlier, 0)} → ${pct(c.recent, 0)} of lists`}>
              <span>{c.card}</span><Bar value={-c.delta} max={maxD} tone="down" /><b className="ml-bad">{pts(c.delta)}</b>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3>Most played</h3>
        <div className="ml-scroll">
          <table className="ml-table">
            <thead><tr><th>Card</th><th>Type</th><th className="r">In lists</th><th className="r">Copies</th><th className="r">Change</th><th className="r">PSO impact</th><th>Played by</th></tr></thead>
            <tbody>
              {r.cards.slice(0, 40).map((c) => (
                <tr key={c.card}>
                  <td>{c.card}</td><td>{c.type}</td><td className="r">{pct(c.adoption)}</td><td className="r">{c.avgCopies.toFixed(1)}</td>
                  <td className={`r ${c.delta > 0.02 ? 'ml-good' : c.delta < -0.02 ? 'ml-bad' : ''}`}>{c.delta ? pts(c.delta) : '–'}</td>
                  <td className="r">{c.psoImpact == null ? '–' : `${c.psoImpact > 0 ? '+' : ''}${c.psoImpact}`}</td>
                  <td>{c.archetypes.slice(0, 2).map((x) => x.name).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ml-muted">PSO impact: win rate in Play Sorcery Online games where the card was drawn, minus games where it wasn't, in points.</p>
      </section>
      <section>
        <h3>Archetype lists</h3>
        <label htmlFor="ml-arch" className="ml-muted">Archetype </label>
        <select id="ml-arch" value={arch} onChange={(e) => setArch(e.target.value)}>
          {r.archetypes.filter((x) => x.entries > 0).map((x) => <option key={x.key} value={x.key}>{x.name} ({x.entries} lists)</option>)}
        </select>
        {a && (
          <div className="ml-archcard">
            <p>{a.entries} lists from {a.events} events · {a.wins} wins · {a.top4} top 4s{a.bestFinish && <> · best {ordinal(a.bestFinish.placement)} at {a.bestFinish.event}</>}
              {a.sampleDeck?.url && /^https?:\/\//.test(a.sampleDeck.url) && <> · <a href={a.sampleDeck.url} target="_blank" rel="noopener">reference list ({a.sampleDeck.player})</a></>}</p>
            {a.variants.length > 1 && <p><b>Variants:</b> {a.variants.map((v) => `${v.label} (${v.lists})`).join(' · ')}</p>}
            <p><b>Core:</b> {a.core.map((c) => `${c.avg.toFixed(0)} ${c.card}`).join(', ')}</p>
            {a.flex.length > 0 && <p><b>Flex:</b> {a.flex.map((c) => `${c.card} ${pct(c.rate, 0)}`).join(', ')}</p>}
          </div>
        )}
      </section>
    </div>
  )
}

function TestingTable({ rows }: { rows: MetaTesting[] }) {
  return (
    <div className="ml-scroll">
      <table className="ml-table">
        <thead><tr><th>Test against</th><th className="r">Field share</th><th className="r">Est. win</th><th className="r">Real games</th><th className="r">Hours</th><th>Why</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.opponent}>
              <td>{t.opponent}</td><td className="r">{pct(t.share)}</td><td className={`r ${winTone(t.p)}`}>{pct(t.p, 0)}</td>
              <td className="r">{t.real.toFixed(0)}</td><td className="r"><b>{t.hours}</b></td><td>{t.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Prep({ r, options }: { r: MetaReport; options: { id: string; label: string; group: string; deck: DeckList }[] }) {
  const [pick, setPick] = useState(options[0]?.id ?? '')
  const [result, setResult] = useState<MetaEvaluation | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function run() {
    const o = options.find((x) => x.id === pick)
    if (!o) return
    setBusy(true); setErr(null)
    try { setResult(await evaluateDeck({ name: o.deck.name, avatar: o.deck.avatar, spellbook: o.deck.spellbook, atlas: o.deck.atlas })) }
    catch (e: any) { setErr(e?.message ?? 'Could not price that deck.') }
    finally { setBusy(false) }
  }
  return (
    <div className="ml-grid">
      <section className="ml-panel">
        <h3>Check a deck against the projected field</h3>
        <p className="ml-muted">The expected win rate is your deck's archetype against the field. The exposure check reads your actual list: which threats the field brings that it carries too few answers for.</p>
        <div className="ml-row">
          <label htmlFor="ml-deck" className="ml-muted">Deck </label>
          <select id="ml-deck" value={pick} onChange={(e) => { setPick(e.target.value); setResult(null) }}>
            {['Your decks', 'Featured decks'].map((g) => {
              const os = options.filter((o) => o.group === g)
              return os.length ? <optgroup key={g} label={g}>{os.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup> : null
            })}
          </select>
          <button disabled={busy || !pick} onClick={run}>{busy ? 'Checking…' : 'Check deck'}</button>
        </div>
        {err && <p className="ml-bad">{err}</p>}
        {result && (
          <div className="ml-eval">
            <p><Pips elements={result.elements} /> <b>{result.name}</b> plays as <b>{result.archetype}</b>
              {result.inField ? <> ({pct(result.inField.projected)} of the projected field, {result.inField.lists} tournament list{result.inField.lists === 1 ? '' : 's'})</> : <> (not seen in the tournament data yet)</>}.
              {result.ev != null && <> Expected win rate against the field: <b className={winTone(result.ev)}>{pct(result.ev)}</b>.</>}</p>
            {result.suggestions.length > 0 ? result.suggestions.map((s) => (
              <div key={s.label} className="ml-sugg"><b>{s.label}</b><div className="ml-cards">{s.cards.map((c) => <span key={c.name} className="ml-card" title={c.note}>{c.name}</span>)}</div></div>
            )) : <p className="ml-good">No major gaps: the list carries enough answers to each threat the field presents widely.</p>}
            <h4>Where to spend testing time</h4>
            <TestingTable rows={result.testing} />
          </div>
        )}
      </section>
      {r.prep.map((p) => (
        <section key={p.name}>
          <h3>{p.name.replace(/ \(top EV\)$/, '')} <small className="ml-muted">expected {pct(p.ev)} vs field</small></h3>
          <TestingTable rows={p.testing} />
        </section>
      ))}
    </div>
  )
}

function Events({ r, status }: { r: MetaReport; status: MetaStatus | null }) {
  return (
    <div className="ml-grid">
      <section>
        <h3>Events in the window ({day(r.window.from)} – {day(r.window.to)})</h3>
        <div className="ml-scroll">
          <table className="ml-table">
            <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th className="r">Players</th><th className="r">Decklists</th></tr></thead>
            <tbody>
              {r.events.map((e) => (
                <tr key={e.id}>
                  <td>{day(e.date)}</td>
                  <td>{e.url && /^https?:\/\//.test(e.url) ? <a href={e.url} target="_blank" rel="noopener">{e.name}</a> : e.name}</td>
                  <td><span className="ml-chip info small">{e.tier}</span></td>
                  <td className="r">{e.players ?? '–'}</td><td className="r">{e.decks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="ml-panel">
        <h3>Sources</h3>
        <ul>{r.sources.map((s) => <li key={s.name}><b>{s.name}</b>: {s.detail}</li>)}</ul>
        {status?.lastError && <p className="ml-bad">Last refresh failed: {status.lastError}</p>}
        {status?.lastResult && <p className="ml-muted">Last refresh: {status.lastResult}</p>}
        <h3>How the numbers are built</h3>
        <ul className="ml-muted">
          <li>Each decklist counts for recency × event tier × event size. Results lose half their weight every {r.settings.halfLifeDays} days, and premier events count most.</li>
          <li>An archetype is Avatar plus elements, the way sorcerycard.io and Play Sorcery Online group decks.</li>
          <li>Strength comes from Play Sorcery Online win rates (counted at half their distance from 50%), finishing positions and logged matches. Matchup cells shrink their games toward the estimate from both decks' strengths.</li>
          <li>Small events, pairings and team testing games are added with the Meta Lab tools in the repository (packages/meta), and they raise the evidence behind every matchup.</li>
        </ul>
      </section>
    </div>
  )
}
