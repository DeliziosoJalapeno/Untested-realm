import { useEffect, useMemo, useState } from 'react'
import { findCard, type DeckList } from '@sorcery/shared'
import { fetchMetaReport, type MetaReport } from '../metaReport'
import {
  add, classifyDecks, countedGames, emptyRec, liveGames, loadLog, onLogChange, updateGame, voidGame,
  type Record3, type TestGame, type TestingLog,
} from '../testingLog'

/** Meta Lab inside the game. MatchupPanel sits beside the log in a constructed game against the computer:
 *  both archetypes, Meta Lab's estimate for the matchup, your own record in it, and the cards the
 *  opponent's archetype is built around. PostGameLog sits on the game-over screen with the result that
 *  was logged to your testing log, a note field, and Void / Restore. */

let reportOnce: Promise<MetaReport | null> | null = null
/** the Meta Lab report, fetched once per page load (null when the server can't give one) */
function metaReport(): Promise<MetaReport | null> {
  reportOnce ??= fetchMetaReport().catch(() => null)
  return reportOnce
}

const pct = (x: number) => `${Math.round(x * 100)}%`
const rec = (r: Record3) => `${r.w}–${r.l}${r.d ? `–${r.d}` : ''}`

function useLog(): TestingLog {
  const [log, setLog] = useState<TestingLog>(loadLog)
  useEffect(() => onLogChange(setLog), [])
  return log
}

/** `compact` (phones): starts collapsed so the log keeps its room */
const MATCHUP_OPEN_KEY = 'sorcery-matchup-open'

export function MatchupPanel({ mine, theirs, compact = false }: { mine: DeckList; theirs: DeckList; compact?: boolean }) {
  const [names, setNames] = useState<[string, string] | null>(null)
  const [report, setReport] = useState<MetaReport | null | undefined>(undefined)
  // collapsed to one line by default so the game log keeps its room; your choice is remembered
  const [open, setOpenState] = useState<boolean>(() => {
    if (compact) return false
    try { return localStorage.getItem(MATCHUP_OPEN_KEY) === '1' } catch { return false }
  })
  const setOpen = (f: (v: boolean) => boolean) => setOpenState((v) => {
    const next = f(v)
    if (!compact) try { localStorage.setItem(MATCHUP_OPEN_KEY, next ? '1' : '0') } catch { /* private mode */ }
    return next
  })
  const log = useLog()
  useEffect(() => {
    let live = true
    classifyDecks([mine, theirs]).then((n) => { if (live) setNames([n[0], n[1]]) })
    metaReport().then((r) => { if (live) setReport(r) })
    return () => { live = false }
  }, [mine.name, theirs.name])

  const record = useMemo(() => {
    const r = emptyRec()
    if (names) for (const g of countedGames(liveGames(log))) if (g.myArchetype === names[0] && g.oppArchetype === names[1]) add(r, g)
    return r
  }, [log, names])

  if (!names) return null
  const [a, b] = names
  const i = report ? report.matrix.names.indexOf(a) : -1, j = report ? report.matrix.names.indexOf(b) : -1
  const p = i >= 0 && j >= 0 ? report!.matrix.p[i][j] : null
  const real = i >= 0 && j >= 0 ? report!.matrix.real[i][j] : 0
  const sim = i >= 0 && j >= 0 ? report!.matrix.n[i][j] - real : 0
  const basis = real >= 3 ? `${Math.round(real)} real games` : sim >= 3 ? 'mostly engine self-play' : 'an estimate from overall strength'
  const keyCards = report?.archetypes.find((x) => x.name === b)?.core
    .filter((c) => findCard(c.card)?.type !== 'Site') // the spells are what you play around
    .slice(0, 6).map((c) => c.card) ?? []

  return (
    <section className="matchup" aria-label="Matchup">
      <header>
        <span className="mu-title">Matchup</span>
        {!open && (
          <span className="mu-summary" data-mu-summary>
            {a} <i>vs</i> {b}{p != null && <> · <b className={p >= 0.55 ? 'mu-good' : p < 0.45 ? 'mu-bad' : ''}>{pct(p)}</b></>}{record.n > 0 && <> · {rec(record)}</>}
          </span>
        )}
        <button className="mu-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Hide' : 'Show'}</button>
      </header>
      {open && (
        <>
          <p className="mu-vs"><b>{a}</b> <span>vs</span> <b>{b}</b></p>
          <p className="mu-line">
            Meta Lab: {p != null ? <b className={p >= 0.55 ? 'mu-good' : p < 0.45 ? 'mu-bad' : ''}>{pct(p)}</b> : <span className="mu-muted">no estimate yet</span>}
            {p != null && <span className="mu-muted"> ({basis})</span>}
          </p>
          <p className="mu-line">Your games: {record.n ? <b>{rec(record)}</b> : <span className="mu-muted">none yet</span>}</p>
          {keyCards.length > 0 && <p className="mu-line mu-cards"><span className="mu-muted">Watch for:</span> {keyCards.join(', ')}</p>}
          {report === null && <p className="mu-muted">Meta Lab couldn't be reached; the matchup numbers will show next time.</p>}
        </>
      )}
    </section>
  )
}

/** The result of this game as it went into your testing log (logged automatically when it ended). */
export function PostGameLog({ startedAt }: { startedAt: number }) {
  const log = useLog()
  const game: TestGame | undefined = useMemo(
    () => liveGames(log).filter((g) => g.auto && g.venue === 'realmforge-bot' && g.at >= startedAt).sort((x, y) => y.at - x.at)[0],
    [log, startedAt],
  )
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (game) setNote(game.notes ?? '') }, [game?.id])
  if (!game) {
    return <p className="postlog postlog-off">This game wasn't added to your testing log (automatic logging is off in Meta Lab → Testing).</p>
  }
  return (
    <div className={`postlog ${game.void ? 'voided' : ''}`}>
      <p>
        Logged to your testing log: <b>{game.result === 'W' ? 'Win' : game.result === 'L' ? 'Loss' : 'Draw'}</b> with {game.myArchetype} vs {game.oppArchetype}
        {game.void && <span className="postlog-void"> · voided ({game.void})</span>}
      </p>
      <textarea
        aria-label="Note on this game" rows={2} maxLength={500} value={note}
        placeholder="What decided it? (saved to your testing log)"
        onChange={(e) => { setNote(e.target.value); setSaved(false) }}
      />
      <div className="postlog-actions">
        <button disabled={note === (game.notes ?? '')} onClick={() => { updateGame(game.id, { notes: note.trim() || undefined, edited: true }); setSaved(true) }}>{saved ? 'Note saved ✓' : 'Save note'}</button>
        {game.void
          ? <button onClick={() => voidGame(game.id, '')}>Count it again</button>
          : <button title="Keep it in your history but don't count it (an engine bug, a misclick)" onClick={() => voidGame(game.id, 'Not a real test')}>Don't count this game</button>}
        <a href="/meta#testing" target="_blank" rel="noopener">Open the testing log ↗</a>
      </div>
    </div>
  )
}
