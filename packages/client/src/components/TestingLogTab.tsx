import { useEffect, useMemo, useState } from 'react'
import type { DeckList } from '@sorcery/shared'
import * as auth from '../auth'
import { evaluateDeck, type MetaEvaluation, type MetaReport } from '../metaReport'
import {
  addGame, autoLogOn, blended, classifyDecks, countedGames, deleteGame, updateGame, voidGame, emptyRec, add, liveGames, loadLog, matrix, onLogChange, setAutoLog, setFocus, syncLog, toCsv, VENUE_LABEL, winRate, wilson,
  type FocusDeck, type FocusRole, type Record3, type TestGame, type TestingLog, type Venue,
} from '../testingLog'

/** Meta Lab → Testing: the preparation plan for your focus decks, and the log of what you've tested
 *  with and against. Games against the computer are logged automatically; everything else is entered
 *  here. Your results are blended with Meta Lab's estimates (which count as 6 games). */

interface DeckOption { id: string; label: string; group: string; deck: DeckList }

const ROLE: Record<FocusRole, { label: string; blurb: string; opponents: number; target: number }> = {
  primary: { label: 'Primary', blurb: 'The deck you expect to register. Full gauntlet against the projected field.', opponents: 8, target: 0 },
  secondary: { label: 'Secondary', blurb: 'The backup. Screen it against the top of the field; it takes over if it tests better.', opponents: 5, target: 6 },
  experiment: { label: 'Experiment', blurb: 'A bounded try. Park it if it wins under 40% after 10 games against the top three.', opponents: 3, target: 5 },
}
/** The plan suggested for an Interrogator/Necromancer player (see the Meta Lab notes): the best deck in
 *  the field on your comfort avatar, the other Necromancer build, and one Interrogator build on probation. */
const SUGGESTED: FocusDeck[] = [
  { deck: 'Fire Necromancer', archetype: 'Fire Necromancer', role: 'primary' },
  { deck: 'Bone Tide', archetype: 'Air/Water Necromancer', role: 'secondary' },
  { deck: 'Interrogator Reacharound', archetype: 'Air/Water Interrogator', role: 'experiment' },
]

const pct = (x: number | null | undefined, d = 0) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`)
const rec = (r: Record3) => `${r.w}–${r.l}${r.d ? `–${r.d}` : ''}`
const tone = (p: number | null) => (p == null ? '' : p >= 0.55 ? 'ml-good' : p < 0.45 ? 'ml-bad' : '')
const today = () => new Date().toISOString().slice(0, 10)

export default function TestingLogTab({ r, options }: { r: MetaReport; options: DeckOption[] }) {
  const [log, setLog] = useState<TestingLog>(loadLog)
  const [sync, setSync] = useState<'idle' | 'syncing' | 'ok' | 'off'>(auth.isSignedIn() ? 'syncing' : 'off')
  useEffect(() => onLogChange(setLog), [])
  useEffect(() => {
    if (!auth.isSignedIn()) return
    syncLog().then((l) => { setLog(l); setSync('ok') }, () => setSync('idle'))
  }, [])
  const history = useMemo(() => liveGames(log).sort((a, b) => b.at - a.at), [log])
  const games = useMemo(() => countedGames(history), [history])
  // what Meta Lab thinks of each matchup, by archetype name
  const estimate = useMemo(() => {
    const m = new Map<string, number>()
    r.matrix.names.forEach((a, i) => r.matrix.names.forEach((b, j) => m.set(`${a}→${b}`, r.matrix.p[i][j])))
    return m
  }, [r])
  const oppChoices = useMemo(() => r.archetypes.filter((a) => a.projected >= 0.005 || a.entries > 0).map((a) => a.name), [r])

  return (
    <div className="ml-grid">
      <p className="ml-fresh">
        {games.length} games counted{history.length > games.length && <> ({history.length - games.length} voided)</>}
        {sync === 'off' && <> · kept in this browser only (sign in on the home screen to keep it on your account)</>}
        {sync === 'syncing' && <> · syncing with your account…</>}
        {sync === 'ok' && <> · synced with your account</>}
        {sync === 'idle' && <> · couldn't reach your account just now; saved in this browser</>}
      </p>
      <Plan log={log} games={games} options={options} r={r} estimate={estimate} />
      <LogForm options={options} oppChoices={oppChoices} focus={log.focus} />
      <Records games={games} estimate={estimate} />
      <History games={history} options={options} oppChoices={oppChoices} />
    </div>
  )
}

// ---------------------------------------------------------------- plan

function Plan({ log, games, options, r, estimate }: { log: TestingLog; games: TestGame[]; options: DeckOption[]; r: MetaReport; estimate: Map<string, number> }) {
  const focus = log.focus ?? []
  const [editing, setEditing] = useState(false)
  const suggestedAvailable = SUGGESTED.every((f) => options.some((o) => o.deck.name === f.deck))
  if (!focus.length || editing) {
    return <FocusPicker options={options} initial={focus.length ? focus : SUGGESTED.filter(() => suggestedAvailable)} onDone={(f) => { if (f) setFocus(f); setEditing(false) }} canCancel={focus.length > 0} />
  }
  return (
    <section className="ml-panel">
      <div className="ml-row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>Your preparation plan</h3>
        <button onClick={() => setEditing(true)}>Change focus decks</button>
      </div>
      <ol className="ml-phases">
        <li><b>Learn the lists.</b> 10 games with each focus deck against the computer, to learn the lines and the mana before testing seriously.</li>
        <li><b>Gauntlet the primary.</b> Hit the game targets below against the projected field. Real opponents count most; games against the computer are fine for learning a matchup's shape.</li>
        <li><b>Screen the others.</b> The secondary plays the top five archetypes, and the experiment plays the top three. Park the experiment if it's under 40% after 10 games.</li>
        <li><b>Decide and tune.</b> Register the deck with the best blended win rate against the field. Then patch its worst matchups and the field weaknesses Meta Lab flags.</li>
      </ol>
      <div className="ml-focus">
        {focus.map((f) => <FocusCard key={f.role + f.deck} f={f} games={games.filter((g) => g.myDeck === f.deck)} option={options.find((o) => o.deck.name === f.deck)} r={r} estimate={estimate} />)}
      </div>
    </section>
  )
}

function FocusPicker({ options, initial, onDone, canCancel }: { options: DeckOption[]; initial: FocusDeck[]; onDone: (f: FocusDeck[] | null) => void; canCancel: boolean }) {
  const [pick, setPick] = useState<Record<FocusRole, string>>(() => ({
    primary: initial.find((f) => f.role === 'primary')?.deck ?? '',
    secondary: initial.find((f) => f.role === 'secondary')?.deck ?? '',
    experiment: initial.find((f) => f.role === 'experiment')?.deck ?? '',
  }))
  const [busy, setBusy] = useState(false)
  async function save() {
    const chosen = (Object.keys(pick) as FocusRole[]).filter((k) => pick[k]).map((role) => ({ role, deck: options.find((o) => o.deck.name === pick[role])!.deck }))
    setBusy(true)
    const names = await classifyDecks(chosen.map((c) => c.deck))
    setBusy(false)
    onDone(chosen.map((c, i) => ({ deck: c.deck.name, archetype: names[i], role: c.role })))
  }
  const groups = [...new Set(options.map((o) => o.group))]
  return (
    <section className="ml-panel">
      <h3>Choose your focus decks</h3>
      <p className="ml-muted">The plan, game targets and progress are built around these. Suggested for an Interrogator/Necromancer player: Fire Necromancer (the strongest deck in the field), Bone Tide (Air/Water Necromancer) as the backup, and Interrogator Reacharound as a bounded experiment.</p>
      {(Object.keys(ROLE) as FocusRole[]).map((role) => (
        <div key={role} className="ml-row">
          <label htmlFor={`focus-${role}`} style={{ minWidth: 90 }}><b>{ROLE[role].label}</b></label>
          <select id={`focus-${role}`} value={pick[role]} onChange={(e) => setPick({ ...pick, [role]: e.target.value })}>
            <option value="">{role === 'primary' ? 'Choose a deck…' : 'None'}</option>
            {groups.map((g) => <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map((o) => <option key={o.id} value={o.deck.name}>{o.label}</option>)}</optgroup>)}
          </select>
          <span className="ml-muted" style={{ margin: 0 }}>{ROLE[role].blurb}</span>
        </div>
      ))}
      <div className="ml-row">
        <button disabled={busy || !pick.primary} onClick={save}>{busy ? 'Saving…' : 'Save focus decks'}</button>
        {canCancel && <button onClick={() => onDone(null)}>Cancel</button>}
      </div>
    </section>
  )
}

function FocusCard({ f, games, option, r, estimate }: { f: FocusDeck; games: TestGame[]; option?: DeckOption; r: MetaReport; estimate: Map<string, number> }) {
  const [ev, setEv] = useState<MetaEvaluation | null>(null)
  useEffect(() => {
    if (!option) return
    let live = true
    evaluateDeck({ name: option.deck.name, avatar: option.deck.avatar, spellbook: option.deck.spellbook, atlas: option.deck.atlas }).then((e) => { if (live) setEv(e) }, () => {})
    return () => { live = false }
  }, [option?.deck.name])
  const total = emptyRec(); games.forEach((g) => add(total, g))
  const role = ROLE[f.role]
  // opponents: the primary follows Meta Lab's testing priorities; the others face the top of the field
  const opps = f.role === 'primary' && ev
    ? ev.testing.map((t) => ({ name: t.opponent, share: t.share, target: Math.min(16, Math.max(4, Math.round(t.hours * 2.5))) }))
    : r.archetypes.filter((a) => a.entries > 0 && a.name !== f.archetype).slice(0, role.opponents).map((a) => ({ name: a.name, share: a.projected, target: role.target }))
  const rows = opps.map((o) => {
    const rr = emptyRec(); games.filter((g) => g.oppArchetype === o.name).forEach((g) => add(rr, g))
    const est = estimate.get(`${f.archetype}→${o.name}`) ?? null
    return { ...o, rec: rr, est, blend: est != null ? blended(rr, est) : winRate(rr) }
  })
  const played = rows.reduce((s, x) => s + Math.min(x.rec.n, x.target), 0), target = rows.reduce((s, x) => s + x.target, 0)
  const learn = games.filter((g) => g.venue === 'realmforge-bot').length
  // the experiment's gate: 10+ games against the top three
  const screen = emptyRec(); rows.slice(0, 3).forEach((x) => { screen.w += x.rec.w; screen.l += x.rec.l; screen.d += x.rec.d; screen.n += x.rec.n })
  const parked = f.role === 'experiment' && screen.n >= 10 && (winRate(screen) ?? 1) < 0.4
  const fieldBlend = rows.length ? rows.reduce((s, x) => s + x.share * (x.blend ?? 0.5), 0) / (rows.reduce((s, x) => s + x.share, 0) || 1) : null
  return (
    <article className={`ml-focuscard ${f.role}`}>
      <header>
        <span className={`ml-chip ${f.role === 'primary' ? 'good' : f.role === 'secondary' ? 'info' : 'warn'}`}>{role.label}</span>
        <b>{f.deck}</b> <span className="ml-muted" style={{ margin: 0 }}>{f.archetype}</span>
        {!option && <span className="ml-bad"> · this deck is no longer in your list</span>}
      </header>
      <p className="ml-statline">
        Meta Lab: <b className={tone(ev?.ev ?? null)}>{pct(ev?.ev ?? null, 1)}</b> vs field · Your games: <b>{total.n ? rec(total) : 'none yet'}</b>{total.n > 0 && <> ({pct(winRate(total))})</>}
        {fieldBlend != null && total.n > 0 && <> · blended vs field <b className={tone(fieldBlend)}>{pct(fieldBlend, 1)}</b></>}
        {' '}· Learning games {Math.min(learn, 10)}/10 · Targets {played}/{target}
      </p>
      <div className="ml-progress"><span style={{ width: `${target ? (played / target) * 100 : 0}%` }} /></div>
      {parked && <p className="ml-bad"><b>Park it:</b> {rec(screen)} ({pct(winRate(screen))}) against the top three after {screen.n} games, below the 40% bar.</p>}
      {f.role === 'experiment' && !parked && screen.n >= 10 && <p className="ml-good"><b>Keep it:</b> {pct(winRate(screen))} against the top three. Promote it to a full gauntlet if it holds up.</p>}
      <div className="ml-scroll">
        <table className="ml-table">
          <thead><tr><th>Against</th><th className="r">Field</th><th className="r">Played / target</th><th className="r">Your record</th><th className="r">Meta Lab</th><th className="r">Blended</th></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.name}>
                <td>{x.name}</td>
                <td className="r">{pct(x.share, 1)}</td>
                <td className="r">{x.rec.n}/{x.target} {x.rec.n >= x.target ? '✓' : ''}</td>
                <td className="r">{x.rec.n ? rec(x.rec) : '–'}</td>
                <td className="r">{pct(x.est)}</td>
                <td className={`r ${tone(x.blend)}`}><b>{pct(x.blend)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

// ---------------------------------------------------------------- logging

// ---------------------------------------------------------------- logging and editing

/** The fields of one game, as the forms hold them. */
interface Fields {
  mine: string
  opp: string
  oppOther: string
  oppDeck: string
  result: 'W' | 'L' | 'D'
  onPlay: '' | 'play' | 'draw'
  venue: Venue
  date: string
  notes: string
}

const localDate = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

function fieldsOf(g: TestGame, oppChoices: string[]): Fields {
  const known = oppChoices.includes(g.oppArchetype)
  return {
    mine: g.myDeck, opp: known ? g.oppArchetype : '__other', oppOther: known ? '' : g.oppArchetype, oppDeck: g.oppDeck ?? '',
    result: g.result, onPlay: g.onPlay == null ? '' : g.onPlay ? 'play' : 'draw', venue: g.venue, date: localDate(g.at), notes: g.notes ?? '',
  }
}

/** The inputs shared by "Log a game" and the history's editor. `idp` keeps element ids unique. */
function GameFields({ v, set, options, oppChoices, idp, extraDeck }: {
  v: Fields; set: (patch: Partial<Fields>) => void; options: DeckOption[]; oppChoices: string[]; idp: string
  /** a deck the game names that is no longer among your decks: kept as a choice so editing doesn't lose it */
  extraDeck?: string
}) {
  const groups = [...new Set(options.map((o) => o.group))]
  return (
    <>
      <label>My deck
        <select id={`${idp}-mine`} value={v.mine} onChange={(e) => set({ mine: e.target.value })}>
          {extraDeck && <option value={extraDeck}>{extraDeck} (no longer in your decks)</option>}
          {groups.map((g) => <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map((o) => <option key={o.id} value={o.deck.name}>{o.label}</option>)}</optgroup>)}
        </select>
      </label>
      <label>Against
        <select id={`${idp}-opp`} value={v.opp} onChange={(e) => set({ opp: e.target.value })}>
          {oppChoices.map((n) => <option key={n} value={n}>{n}</option>)}
          <option value="__other">Other…</option>
        </select>
      </label>
      {v.opp === '__other' && <label>Archetype<input id={`${idp}-opp-other`} value={v.oppOther} onChange={(e) => set({ oppOther: e.target.value })} placeholder="e.g. Earth/Water Sorcerer" maxLength={60} /></label>}
      <label>Their list (optional)<input id={`${idp}-oppdeck`} value={v.oppDeck} onChange={(e) => set({ oppDeck: e.target.value })} placeholder="name or link" maxLength={80} /></label>
      <fieldset className="ml-seg"><legend>Result</legend>
        {(['W', 'L', 'D'] as const).map((x) => <button type="button" key={x} aria-pressed={v.result === x} className={v.result === x ? 'selected' : ''} onClick={() => set({ result: x })}>{x === 'W' ? 'Win' : x === 'L' ? 'Loss' : 'Draw'}</button>)}
      </fieldset>
      <fieldset className="ml-seg"><legend>I was</legend>
        {(['play', 'draw', ''] as const).map((x) => <button type="button" key={x || 'unk'} aria-pressed={v.onPlay === x} className={v.onPlay === x ? 'selected' : ''} onClick={() => set({ onPlay: x })}>{x === 'play' ? 'On the play' : x === 'draw' ? 'On the draw' : 'Not noted'}</button>)}
      </fieldset>
      <label>Where
        <select id={`${idp}-venue`} value={v.venue} onChange={(e) => set({ venue: e.target.value as Venue })}>
          {(Object.keys(VENUE_LABEL) as Venue[]).map((x) => <option key={x} value={x}>{VENUE_LABEL[x]}</option>)}
        </select>
      </label>
      <label>Date<input id={`${idp}-date`} type="date" value={v.date} max={today()} onChange={(e) => set({ date: e.target.value })} /></label>
      <label className="wide">Notes (optional)<textarea id={`${idp}-notes`} value={v.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} maxLength={500} placeholder="What decided it? Mulligans, key cards, misplays, sideboard changes…" /></label>
    </>
  )
}

const oppNameOf = (v: Fields) => (v.opp === '__other' ? v.oppOther.trim() : v.opp)

function LogForm({ options, oppChoices, focus }: { options: DeckOption[]; oppChoices: string[]; focus?: FocusDeck[] }) {
  const primary = focus?.find((f) => f.role === 'primary')?.deck
  const [v, setV] = useState<Fields>(() => ({
    mine: primary ?? options[0]?.deck.name ?? '', opp: oppChoices[0] ?? '', oppOther: '', oppDeck: '', result: 'W', onPlay: '', venue: 'paper', date: today(), notes: '',
  }))
  const [touched, setTouched] = useState(false)
  // follow the primary focus deck (set after this form first appeared) until you pick a deck yourself
  useEffect(() => { if (primary && !touched) setV((x) => ({ ...x, mine: primary })) }, [primary, touched])
  const set = (patch: Partial<Fields>) => { if ('mine' in patch) setTouched(true); setV((x) => ({ ...x, ...patch })) }
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [auto, setAuto] = useState(autoLogOn())

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const o = options.find((x) => x.deck.name === v.mine)
    const oppName = oppNameOf(v)
    if (!o || !oppName) { setMsg('Choose your deck and the opponent’s archetype.'); return }
    setBusy(true)
    const [arch] = await classifyDecks([o.deck])
    addGame({
      at: Date.parse(v.date + 'T12:00:00') || Date.now(), myDeck: o.deck.name, myArchetype: arch, oppArchetype: oppName, oppDeck: v.oppDeck.trim() || undefined,
      result: v.result, onPlay: v.onPlay === '' ? null : v.onPlay === 'play', venue: v.venue, notes: v.notes.trim() || undefined,
    })
    setBusy(false)
    setMsg(`Logged: ${o.deck.name} ${v.result === 'W' ? 'beat' : v.result === 'L' ? 'lost to' : 'drew with'} ${oppName}.`)
    setV((x) => ({ ...x, notes: '', oppDeck: '' }))
  }

  return (
    <section className="ml-panel">
      <h3>Log a game</h3>
      <form className="ml-form" onSubmit={submit}>
        <GameFields v={v} set={set} options={options} oppChoices={oppChoices} idp="tl" />
        <div className="ml-row wide">
          <button type="submit" disabled={busy}>{busy ? 'Logging…' : 'Log game'}</button>
          {msg && <span className="ml-muted" style={{ margin: 0 }}>{msg}</span>}
        </div>
      </form>
      <label className="ml-check"><input id="tl-auto" type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); setAutoLog(e.target.checked) }} /> Log my games against the computer automatically (not sealed practice or lessons)</label>
    </section>
  )
}

/** Edit one logged game in place. Changing your deck re-reads its archetype; the rest is saved as typed. */
function GameEditor({ g, options, oppChoices, onClose }: { g: TestGame; options: DeckOption[]; oppChoices: string[]; onClose: (msg?: string) => void }) {
  const [v, setV] = useState<Fields>(() => fieldsOf(g, oppChoices))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const known = options.some((o) => o.deck.name === g.myDeck)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const oppName = oppNameOf(v)
    if (!v.mine || !oppName) { setErr('Your deck and the opponent’s archetype can’t be empty.'); return }
    setBusy(true)
    let myArchetype = g.myArchetype
    if (v.mine !== g.myDeck) {
      const o = options.find((x) => x.deck.name === v.mine)
      if (o) [myArchetype] = await classifyDecks([o.deck])
    }
    updateGame(g.id, {
      myDeck: v.mine, myArchetype, oppArchetype: oppName, oppDeck: v.oppDeck.trim() || undefined, result: v.result,
      onPlay: v.onPlay === '' ? null : v.onPlay === 'play', venue: v.venue, notes: v.notes.trim() || undefined,
      // keep the original time of day unless the date itself changed
      at: v.date === localDate(g.at) ? g.at : Date.parse(v.date + 'T12:00:00') || g.at,
      edited: true,
    })
    setBusy(false)
    onClose(`Saved your changes to the ${new Date(g.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} game.`)
  }

  return (
    <form className="ml-form ml-editor" onSubmit={save} aria-label="Edit this game">
      <GameFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} options={options} oppChoices={oppChoices} idp={`te-${g.id}`} extraDeck={known ? undefined : g.myDeck} />
      <div className="ml-row wide">
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" onClick={() => onClose()}>Cancel</button>
        {g.auto && <span className="ml-muted" style={{ margin: 0 }}>Logged automatically from a game against the computer.</span>}
        {err && <span className="ml-bad">{err}</span>}
      </div>
    </form>
  )
}

function Records({ games, estimate }: { games: TestGame[]; estimate: Map<string, number> }) {
  const [venues, setVenues] = useState<'all' | 'real'>('all')
  const pool = venues === 'real' ? games.filter((g) => g.venue !== 'realmforge-bot') : games
  const m = matrix(pool)
  const opps = [...new Set(pool.map((g) => g.oppArchetype))].sort()
  const decks = new Map<string, Record3>()
  for (const g of pool) { const r = decks.get(g.myDeck) ?? emptyRec(); add(r, g); decks.set(g.myDeck, r) }
  if (!games.length) return null
  return (
    <section>
      <div className="ml-row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>Tested with × against</h3>
        <select id="tl-venues" value={venues} onChange={(e) => setVenues(e.target.value as 'all' | 'real')} aria-label="Which games">
          <option value="all">All games</option>
          <option value="real">Real opponents only (not the computer)</option>
        </select>
      </div>
      <p className="ml-muted">Your record in each matchup, with Meta Lab's estimate under it. Rows are the archetypes you played, columns the archetypes you faced.</p>
      <div className="ml-scroll">
        <table className="ml-matrix ml-recmx">
          <thead><tr><th />{opps.map((o) => <th key={o} className="col"><span>{o}</span></th>)}</tr></thead>
          <tbody>
            {[...m.keys()].sort().map((mine) => (
              <tr key={mine}>
                <th className="rowh">{mine}</th>
                {opps.map((o) => {
                  const r = m.get(mine)!.get(o)
                  const est = estimate.get(`${mine}→${o}`)
                  if (!r) return <td key={o} className="mirror">{est != null ? <small>{pct(est)}</small> : ''}</td>
                  const p = winRate(r)!
                  const ci = wilson(r)
                  return (
                    <td key={o} className={tone(p)} title={`${mine} vs ${o}: ${rec(r)} (${pct(p)}${ci ? `, 95% range ${pct(ci[0])}–${pct(ci[1])}` : ''})${est != null ? ` · Meta Lab ${pct(est)}` : ''}`}>
                      {rec(r)}<br /><small>{pct(p)}{est != null ? ` · ${pct(est)}` : ''}</small>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4>By deck</h4>
      <div className="ml-scroll">
        <table className="ml-table">
          <thead><tr><th>Deck</th><th className="r">Games</th><th className="r">Record</th><th className="r">Win rate</th><th className="r">95% range</th></tr></thead>
          <tbody>
            {[...decks].sort((a, b) => b[1].n - a[1].n).map(([d, r]) => { const ci = wilson(r); return (
              <tr key={d}><td>{d}</td><td className="r">{r.n}</td><td className="r">{rec(r)}</td><td className={`r ${tone(winRate(r))}`}>{pct(winRate(r))}</td><td className="r">{ci ? `${pct(ci[0])}–${pct(ci[1])}` : '–'}</td></tr>
            ) })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const VOID_REASONS = ['Engine bug', 'Misclick or misplay of the interface', 'Not a real test (goldfish, concession)', 'Wrong deck logged']

/** Void with a reason: the game stays in the history but leaves every record and target. */
function VoidButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button title="Keep this game in the history but stop counting it" onClick={() => setOpen(true)}>Void</button>
  return (
    <span className="ml-voidpick">
      <select autoFocus aria-label="Why void this game" defaultValue="" onChange={(e) => { if (e.target.value) { voidGame(id, e.target.value); setOpen(false) } }}>
        <option value="" disabled>Why?</option>
        {VOID_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <button onClick={() => setOpen(false)}>Cancel</button>
    </span>
  )
}

function History({ games, options, oppChoices }: { games: TestGame[]; options: DeckOption[]; oppChoices: string[] }) {
  const [all, setAll] = useState(false)
  const [csv, setCsv] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const shown = all ? games : games.slice(0, 25)
  function download() {
    const text = toCsv([...games].sort((a, b) => a.at - b.at))
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
      const a = document.createElement('a'); a.href = url; a.download = `testing-log-${today()}.csv`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch { /* fall through to the text box */ }
    setCsv(text)
  }
  return (
    <section>
      <div className="ml-row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>Game history</h3>
        {games.length > 0 && <button onClick={download}>Export CSV</button>}
      </div>
      {games.length > 0 && <p className="ml-muted">Edit fixes a game's details. Void keeps a game here but stops counting it (an engine bug, a misclick); Restore brings it back.</p>}
      {saved && <p className="ml-good" role="status">{saved}</p>}
      {!games.length ? (
        <p className="ml-muted">No games yet. Log one above, or play a game against the computer: it's logged when it ends.</p>
      ) : (
        <div className="ml-scroll">
          <table className="ml-table">
            <thead><tr><th>Date</th><th>My deck</th><th>Against</th><th>Result</th><th>Play/draw</th><th>Where</th><th>Notes</th><th /></tr></thead>
            <tbody>
              {shown.map((g) => editing === g.id ? (
                <tr key={g.id} className="ml-editing">
                  <td colSpan={8}>
                    <GameEditor g={g} options={options} oppChoices={oppChoices} onClose={(msg) => { setEditing(null); setSaved(msg ?? null) }} />
                  </td>
                </tr>
              ) : (
                <tr key={g.id} className={g.void ? 'ml-void' : ''}>
                  <td>{new Date(g.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{g.void && <><br /><span className="ml-chip warn small">void</span></>}</td>
                  <td>{g.myDeck}<br /><small>{g.myArchetype}</small></td>
                  <td>{g.oppArchetype}{g.oppDeck && <><br /><small>{g.oppDeck}</small></>}</td>
                  <td className={g.result === 'W' ? 'ml-good' : g.result === 'L' ? 'ml-bad' : ''}><b>{g.result === 'W' ? 'Win' : g.result === 'L' ? 'Loss' : 'Draw'}</b></td>
                  <td>{g.onPlay == null ? '–' : g.onPlay ? 'Play' : 'Draw'}</td>
                  <td>{VENUE_LABEL[g.venue]}{g.auto && <small> (auto)</small>}{g.edited && <small> (edited)</small>}</td>
                  <td className="ml-notes">{g.void && <><b>Voided: {g.void}</b><br /></>}{g.notes ?? ''}</td>
                  <td className="ml-acts">
                    <button title="Change this game's details" onClick={() => { setEditing(g.id); setSaved(null) }}>Edit</button>
                    {g.void
                      ? <button title="Count this game again" onClick={() => voidGame(g.id, '')}>Restore</button>
                      : <VoidButton id={g.id} />}
                    <button className="danger" title="Delete this game" aria-label={`Delete the game on ${new Date(g.at).toLocaleDateString()}`} onClick={() => deleteGame(g.id)}>🗑</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {games.length > 25 && <button onClick={() => setAll(!all)}>{all ? 'Show the latest 25' : `Show all ${games.length}`}</button>}
      {csv && <textarea className="ml-csv" readOnly value={csv} rows={6} aria-label="Testing log as CSV" onFocus={(e) => e.currentTarget.select()} />}
    </section>
  )
}
