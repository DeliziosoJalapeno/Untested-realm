import { useEffect, useMemo, useState } from 'react'
import type { ClockConfig, DeckList } from '@sorcery/shared'
import type { SealedConfig } from '../net'
import { loadDecks, SOLO_SEALED_KEY, type SoloSealedCfg } from '../App'
import * as auth from '../auth'
import { claudeStatus, claudeEconomy, setClaudeEconomy, type ClaudeStatus } from '../claude_bot'
import type { RoomInfo } from '../auth'
import DeckPreview from './DeckPreview'
import CardImg from './CardImg'
import { useMobileMode } from '../mobile'
import { CHANGELOG } from '../changelog'
import { ACHIEVEMENTS, PRECONS } from '@sorcery/shared'
import { unlockedCount } from '../achievements'
import { AchievementsModal } from './Achievements'
import SettingsModal from './SettingsModal'
import { getSetting, subscribeSettings, homepageQualityChosen } from '../settings'

/** live-reactive home-screen quality — re-renders when the setting changes. On MOBILE, until the user
 *  explicitly picks a look, it defaults to 'boring' (the classic page), since the full-bleed art cover
 *  is desktop-oriented. An explicit choice is always honored on both. */
function useHomepageQuality(mobile: boolean) {
  const compute = () => (mobile && !homepageQualityChosen()) ? 'boring' as const : getSetting('homepageQuality')
  const [q, setQ] = useState(compute)
  useEffect(() => {
    setQ(compute())
    return subscribeSettings(() => setQ(compute()))
  }, [mobile])
  return q
}

// Decorative card-art showcase flanking the home page on desktop (hidden on mobile). Four columns —
// two per side — of the TRICKIEST non-site cards: the ones carrying the most engine tests (a proxy for
// how hard their effect was to get right). No Ordinary cards, and vanilla combat-dummy fixtures excluded.
// Each column is top→bottom; row 1 (and the last row) fade under the rail's top/bottom mask, so the
// marquee cards sit in row 2 and a sacrificial card takes the cropped row 1. Edit to re-curate.
const SHOWCASE_COLUMNS: string[][] = [
  ['Fireball', 'Vivien the Enchantress', 'Wildfire', 'Conqueror Worm'],     // left, outer
  ['Giant Shark', 'Magellan Globe', 'Enchantress', 'Crusade'],              // left, inner
  ['Eclipse', 'Hillock Basilisk', 'Chaos Twister', 'Locusts of Illyria'],   // right, inner
  ['Pudge Butcher', 'Imposter', 'Mephistopheles', 'Poisonous Dagger'],      // right, outer
]

/** "25+30" for a base+increment clock, or "untimed" */
function fmtClockCfg(c: { base: number; inc: number } | null): string {
  return c ? `${Math.round(c.base / 60000)}+${Math.round(c.inc / 1000)}` : 'untimed'
}

/** Render the changelog's inline markdown to React nodes: **bold**, *italic*, `code`,
 *  and [text](url). Left-to-right, bold matched before italic so `**x**` isn't split. */
function renderInlineMd(text: string): React.ReactNode[] {
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g
  const nodes: React.ReactNode[] = []
  let last = 0
  let key = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index))
    const bold = m[1] ?? m[2]
    if (bold !== undefined) nodes.push(<strong key={key++}>{bold}</strong>)
    else if (m[3] !== undefined) nodes.push(<em key={key++}>{m[3]}</em>)
    else if (m[4] !== undefined) nodes.push(<code key={key++}>{m[4]}</code>)
    else if (m[5] !== undefined) nodes.push(<a key={key++} href={m[6]} target="_blank" rel="noreferrer">{m[5]}</a>)
    last = re.lastIndex
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

export default function Home({
  username,
  onAuth,
  onHotseat,
  onOnline,
  onSealed,
  onVsBot,
  onSealedSolo,
  onDecks,
  onCollection,
  onScenarios,
  onTutorial,
  onPuzzles,
  onWatchReplay,
  onMetaLab,
  isAdmin,
  onOpenBugs,
  initialRoomCode,
}: {
  username: string | null
  onAuth: (username: string | null) => void
  onHotseat: (a: DeckList, b: DeckList, clock: ClockConfig | null, secondSeer?: boolean) => void
  onOnline: (mode: 'create' | 'join' | 'spectate' | 'matchmake' | 'rejoin', name: string, deck: DeckList | null, code?: string, clock?: ClockConfig | null, isPublic?: boolean, secondSeer?: boolean, precon?: boolean) => void
  onSealed: (mode: 'create' | 'join', name: string, opts: { cfg?: SealedConfig; code?: string; clock?: ClockConfig | null; isPublic?: boolean; secondSeer?: boolean }) => void
  onVsBot: (mine: DeckList, bot: DeckList, clock: ClockConfig | null, stepBot: boolean, difficulty: 'fast' | 'thinking' | 'claude', secondSeer?: boolean) => void
  /** sealed practice: open boosters, build, and play the computer, which builds from its own boosters */
  onSealedSolo: (cfg: SoloSealedCfg, again?: { seed: number; botSeed: number; deck?: DeckList | null }) => void
  onDecks: () => void
  onCollection: () => void
  onScenarios: () => void
  onTutorial: () => void
  onPuzzles: () => void
  onWatchReplay: () => void
  /** the Meta Lab tab: tournament metagame analysis and event preparation */
  onMetaLab: () => void
  isAdmin?: boolean
  onOpenBugs?: () => void
  initialRoomCode?: string | null
}) {
  const decks = loadDecks()
  const { mobile } = useMobileMode()
  const quality = useHomepageQuality(mobile) // 'high' = new cover art + serif title, 'boring' = classic page, 'low' = paint meme cover; mobile defaults to 'boring'
  const [name, setName] = useState(localStorage.getItem('sorcery-name') ?? username ?? '')
  // account form
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [authUser, setAuthUser] = useState('')
  const [authPass, setAuthPass] = useState('')
  const [authMsg, setAuthMsg] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [showChangelog, setShowChangelog] = useState(false)
  const [showAchv, setShowAchv] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  // the home menu: which section is open, and how to play (remembered on this device)
  const [section, setSection] = useState<'play' | 'learn'>('play')
  const [playTab, setPlayTabState] = useState<'computer' | 'online' | 'hotseat'>(() => {
    if (initialRoomCode) return 'online'
    try { const t = localStorage.getItem('sorcery-home-tab'); if (t === 'computer' || t === 'online' || t === 'hotseat') return t } catch { /* storage blocked */ }
    return 'computer'
  })
  // on a narrow screen the section opens below the menu: bring it into view
  const openSection = (k: 'play' | 'learn') => {
    setSection(k)
    if (typeof window !== 'undefined' && window.innerWidth <= 860) requestAnimationFrame(() => document.querySelector('.home-stage')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }))
  }
  const setPlayTab = (t: 'computer' | 'online' | 'hotseat') => { setPlayTabState(t); try { localStorage.setItem('sorcery-home-tab', t) } catch { /* storage blocked */ } }
  // gate the Achievements entry: it stays hidden until you've earned at least one
  const achvGot = unlockedCount()
  const achvTotal = ACHIEVEMENTS.length

  async function submitAuth() {
    if (authBusy || !authUser.trim() || !authPass) return
    setAuthBusy(true); setAuthMsg(null)
    try {
      const u = authMode === 'register' ? await auth.register(authUser.trim(), authPass) : await auth.login(authUser.trim(), authPass)
      setAuthPass('')
      await onAuth(u)
    } catch (e: any) {
      setAuthMsg(e?.message ?? 'Something went wrong.')
    } finally {
      setAuthBusy(false)
    }
  }
  async function doLogout() {
    await auth.logout()
    await onAuth(null)
  }
  const [deckId, setDeckId] = useState(decks[0]?.id ?? '')
  const [deckBId, setDeckBId] = useState(decks[1]?.id ?? decks[0]?.id ?? '')
  const [code, setCode] = useState('')
  const [makePublic, setMakePublic] = useState(false)
  const [rooms, setRooms] = useState<RoomInfo[] | null>(null)
  const [myRooms, setMyRooms] = useState<auth.MyRoomInfo[]>([]) // YOUR live games (signed in)
  const [lobbyErr, setLobbyErr] = useState<string | null>(null)
  // admin replies about YOUR bug reports → a dismissable home notification (signed in only)
  const [myBugs, setMyBugs] = useState<auth.MyBug[]>([])
  const [bugsDismissed, setBugsDismissed] = useState(false)
  useEffect(() => {
    if (!username) { setMyBugs([]); return }
    auth.fetchMyBugs().then(setMyBugs).catch(() => { /* offline */ })
  }, [username])
  function refreshRooms() {
    auth.fetchRooms().then((rs) => { setRooms(rs); setLobbyErr(null) }).catch((e) => setLobbyErr(e?.message ?? 'Could not load rooms.'))
    if (username) auth.fetchMyRooms().then(setMyRooms).catch(() => { /* offline */ })
    else setMyRooms([])
  }
  useEffect(() => {
    refreshRooms()
    const id = setInterval(refreshRooms, 5000) // keep the lobby fresh
    return () => clearInterval(id)
    // re-subscribe when you sign in / out, so "🎮 Your games" (account-based, cross-device
    // rejoin) appears the moment you log in — not only after a page reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username])

  // optional chess clock (off by default; enabling defaults to 15 + 30)
  const [stepBot, setStepBot] = useState(false) // pause the computer after each action
  const [economy, setEconomy] = useState(claudeEconomy)
  const [botDifficulty, setBotDifficulty] = useState<'fast' | 'thinking' | 'claude'>('thinking') // 'thinking' = strong search bot
  // the Claude opponent needs the server to hold an Anthropic API key — ask once whether it does
  const [claude, setClaude] = useState<ClaudeStatus | null>(null)
  useEffect(() => { let live = true; claudeStatus().then((s) => { if (live) setClaude(s) }); return () => { live = false } }, [])
  const [clockOn, setClockOn] = useState(false)
  const [baseMin, setBaseMin] = useState(15)
  const [incSec, setIncSec] = useState(30)
  const clockConfig = (): ClockConfig | null =>
    clockOn && baseMin > 0 ? { base: Math.round(baseMin * 60_000), inc: Math.round(Math.max(0, incSec) * 1000) } : null

  // sealed room config (open packs + timed deckbuild)
  const [sealedMode, setSealedMode] = useState(false)
  const [secondSeer, setSecondSeer] = useState(false) // optional rule: 2nd player gets the Seer peek on turn 2
  const [showRoomOpts, setShowRoomOpts] = useState(false) // "Create room" options popup (public/sealed/second seer/clock)
  const [sealEdition, setSealEdition] = useState('Random')
  const [sealPacks, setSealPacks] = useState(6)
  const [sealBuildMin, setSealBuildMin] = useState(20)
  const soloSealedCfg = (): SoloSealedCfg => ({ edition: sealEdition, numPacks: sealPacks, difficulty: botDifficulty, clock: clockConfig(), stepBot, secondSeer })
  // the boosters of the last sealed practice, to build from them again
  const lastSoloSealed = useMemo(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SOLO_SEALED_KEY) ?? 'null')
      return v && typeof v.seed === 'number' && typeof v.botSeed === 'number' && v.cfg?.edition ? (v as { cfg: SoloSealedCfg; seed: number; botSeed: number; deck?: DeckList | null }) : null
    } catch { return null }
  }, [])
  const sealedCfg = (): SealedConfig => ({ edition: sealEdition, numPacks: sealPacks, deckbuildMin: sealBuildMin })

  // 🃏 Precon mode: every deck picker (yours, the computer's, Player 2's) offers only the 12 official
  // precons, and "Create room" makes a precon room (both seats must bring an unedited precon).
  const [preconMode, setPreconModeRaw] = useState(() => { try { return localStorage.getItem('sorcery-precon-mode') === '1' } catch { return false } })
  const setPreconMode = (on: boolean) => { setPreconModeRaw(on); try { localStorage.setItem('sorcery-precon-mode', on ? '1' : '0') } catch { /* storage blocked */ } }
  const [preconId, setPreconId] = useState(() => { try { return localStorage.getItem('sorcery-precon-a') ?? PRECONS[0].id } catch { return PRECONS[0].id } })
  const [preconBId, setPreconBId] = useState(PRECONS[1].id)
  const pickPrecon = (id: string) => { setPreconId(id); try { localStorage.setItem('sorcery-precon-a', id) } catch { /* storage blocked */ } }
  const myPrecon = PRECONS.find((p) => p.id === preconId) ?? PRECONS[0]
  const userDeck = decks.find((d) => d.id === deckId) ?? decks[0]
  const deck = preconMode ? myPrecon : userDeck
  const deck2 = preconMode ? (PRECONS.find((p) => p.id === preconBId) ?? PRECONS[1]) : (decks.find((d) => d.id === deckBId) ?? decks[0])
  // a precon <select>'s options, grouped by set
  const preconOptions = (['Alpha', 'Beta', 'Gothic', 'Frost Mage vs Lavamancer'] as const).map((set) => (
    <optgroup key={set} label={set}>
      {PRECONS.filter((p) => p.set === set).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </optgroup>
  ))

  function remember() {
    localStorage.setItem('sorcery-name', name)
  }

  // every "Start"/"Play" action first opens a full-screen preview of the player's chosen
  // deck; you may switch decks right there, and `go` runs (with the chosen deck) only after
  // you Confirm. Cancel dismisses without launching.
  const [pendingStart, setPendingStart] = useState<{ deck: DeckList; go: (chosen: DeckList) => void; precon: boolean } | null>(null)
  // `precon` (default: the current mode) = the preview's deck switcher offers the precons, not your decks
  const confirmStart = (d: DeckList | undefined, go: (chosen: DeckList) => void, precon = preconMode) => {
    if (!d) return
    setPendingStart({ deck: d, go, precon })
  }

  if (pendingStart) {
    return (
      <DeckPreview
        deck={pendingStart.deck}
        decks={pendingStart.precon ? PRECONS : decks}
        onConfirm={(chosen) => {
          const go = pendingStart.go
          if (pendingStart.precon) pickPrecon(chosen.id ?? preconId); else setDeckId(chosen.id ?? deckId)
          setPendingStart(null); go(chosen)
        }}
        onCancel={() => setPendingStart(null)}
      />
    )
  }

  return (
    <div className={`home ${quality === 'low' ? 'lq' : 'hq'}`}>
      {/* desktop-only decorative card-art showcase in the empty side margins (4 columns, 2 per side) — the classic ("boring") page only */}
      {!mobile && quality === 'boring' && (
        <>
          <aside className="home-artrail left" aria-hidden="true">
            {SHOWCASE_COLUMNS.slice(0, 2).map((col, i) => (
              <div className="home-artcol" key={i}>
                {col.map((n) => <CardImg key={n} name={n} className="showcase-card" />)}
              </div>
            ))}
          </aside>
          <aside className="home-artrail right" aria-hidden="true">
            {SHOWCASE_COLUMNS.slice(2, 4).map((col, i) => (
              <div className="home-artcol" key={i}>
                {col.map((n) => <CardImg key={n} name={n} className="showcase-card" />)}
              </div>
            ))}
          </aside>
        </>
      )}
      {quality !== 'low' && (
        <span className="art-credit" title="Background: Survivors of Serava (Sorcery: Contested Realm, Gothic)">
          background: Survivors of Serava — art © Quinton Hoover
        </span>
      )}
      {showAchv && <AchievementsModal onClose={() => setShowAchv(false)} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}

      {showRoomOpts && (
        <div className="changelog-overlay" data-overlay="roomopts" onClick={() => setShowRoomOpts(false)}>
          <div className="roomopts-modal" onClick={(e) => e.stopPropagation()}>
            <div className="changelog-head">
              <h2>Create a room</h2>
              <button className="changelog-close" data-close="1" onClick={() => setShowRoomOpts(false)} title="Close">✕</button>
            </div>
            <div className="roomopts-body">
              <label title="Public rooms appear in the lobby for anyone to join or spectate. Private rooms are shareable only via their link.">
                <input type="checkbox" checked={makePublic} onChange={(e) => setMakePublic(e.target.checked)} /> <span className="opt-name">public</span>
                <span className="opt-desc">listed in the lobby for anyone to join or spectate</span>
              </label>
              <label title="Precon: both players pick one of the official preconstructed decks (Alpha, Beta, Gothic, and Frost Mage vs Lavamancer as work in progress), unedited.">
                <input type="checkbox" data-precon-room checked={preconMode} onChange={(e) => { setPreconMode(e.target.checked); if (e.target.checked) setSealedMode(false) }} /> <span className="opt-name">🃏 precon</span>
                <span className="opt-desc">precon vs precon — each player picks an official precon</span>
              </label>
              {!preconMode && (
                <label title="Sealed: open packs and build a deck on the spot against a timer, instead of bringing a deck.">
                  <input type="checkbox" checked={sealedMode} onChange={(e) => setSealedMode(e.target.checked)} /> <span className="opt-name">🎴 sealed</span>
                  <span className="opt-desc">open packs and build on a timer (no deck needed)</span>
                </label>
              )}
              <label title="Optional rule — the player going SECOND is granted the Seer avatar's peek (look at the top of your spellbook or atlas, keep it or bottom it) on their first turn (turn 2).">
                <input type="checkbox" checked={secondSeer} onChange={(e) => setSecondSeer(e.target.checked)} /> <span className="opt-name">🔮 second seer</span>
                <span className="opt-desc">the 2nd player gets the Seer peek on turn 2</span>
              </label>
              <div className="clockcfg">
                <label><input type="checkbox" checked={clockOn} onChange={(e) => setClockOn(e.target.checked)} /> ⏱ Clock</label>
                {clockOn && (
                  <>
                    <input type="number" min={0} value={baseMin} onChange={(e) => setBaseMin(Number(e.target.value))} style={{ width: '3.5em' }} /> min
                    <span className="or">+</span>
                    <input type="number" min={0} value={incSec} onChange={(e) => setIncSec(Number(e.target.value))} style={{ width: '3.5em' }} /> s/turn
                    <button onClick={() => { setBaseMin(5); setIncSec(15) }}>5+15</button>
                    <button onClick={() => { setBaseMin(15); setIncSec(30) }}>15+30</button>
                    <button onClick={() => { setBaseMin(30); setIncSec(30) }}>30+30</button>
                  </>
                )}
              </div>
              {sealedMode && (
                <div className="sealcfg">
                  <span className="or">sealed:</span>
                  <label>
                    <select value={sealEdition} onChange={(e) => setSealEdition(e.target.value)}>
                      {['Random', 'Alpha', 'Beta', 'Arthurian Legends', 'Gothic'].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </label>
                  <label>×<input type="number" min={1} max={12} value={sealPacks} onChange={(e) => setSealPacks(Math.min(12, Math.max(1, Number(e.target.value) || 6)))} style={{ width: '3.5em' }} /> packs</label>
                  <label>🛠 <input type="number" min={1} max={60} value={sealBuildMin} onChange={(e) => setSealBuildMin(Math.min(60, Math.max(1, Number(e.target.value) || 20)))} style={{ width: '3.5em' }} /> min to build</label>
                  <span title="The in-game play clock uses the ⏱ Clock setting above.">play clock: <b>{fmtClockCfg(clockConfig())}</b></span>
                </div>
              )}
            </div>
            <div className="roomopts-foot">
              {sealedMode && !preconMode ? (
                <button onClick={() => { setShowRoomOpts(false); remember(); onSealed('create', username || name || 'Player 1', { cfg: sealedCfg(), clock: clockConfig(), isPublic: makePublic, secondSeer }) }}>
                  Create {makePublic ? 'public ' : 'private '}sealed room
                </button>
              ) : (
                <button disabled={!deck} onClick={() => { setShowRoomOpts(false); confirmStart(deck, (d) => { remember(); onOnline('create', username || name || 'Player 1', d, undefined, clockConfig(), makePublic, secondSeer, preconMode) }) }}>
                  Create {makePublic ? 'public ' : 'private '}{preconMode ? 'precon ' : ''}room
                </button>
              )}
              <button data-cancel="1" onClick={() => setShowRoomOpts(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showChangelog && (
        <div className="changelog-overlay" data-overlay="changelog" onClick={() => setShowChangelog(false)}>
          <div className="changelog-modal" onClick={(e) => e.stopPropagation()}>
            <div className="changelog-head">
              <h2>Changelog</h2>
              <button className="changelog-close" data-close="1" onClick={() => setShowChangelog(false)} title="Close">✕</button>
            </div>
            <div className="changelog-body">
              {CHANGELOG.map((entry, i) => (
                <details key={entry.version} open={i === 0} className="changelog-entry">
                  <summary>
                    <span className="cl-version">v{entry.version}</span>
                    {entry.date && <span className="cl-date">{entry.date}</span>}
                    <span className="cl-count">{entry.changes.length} change{entry.changes.length === 1 ? '' : 's'}</span>
                  </summary>
                  {entry.sections.map((section, s) => (
                    <div key={s} className="cl-section">
                      {section.title && <h4 className="cl-section-title">{renderInlineMd(section.title)}</h4>}
                      <ul>
                        {section.changes.map((c, j) => (
                          <li key={j}>{renderInlineMd(c)}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </details>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="home-layout">
        <aside className="home-side">
          <h1>Realmforge</h1>
          <p className="subtitle">
            <button className="linklike changelog-open" onClick={() => setShowChangelog(true)}>
              📜 What’s new (v{CHANGELOG[0].version})
            </button>
          </p>
          {/* ONE menu: each entry opens its section beside it, or goes straight to its screen */}
          <nav className="home-menu" aria-label="Main menu">
            <MenuItem icon="⚔" label="Play" desc="Against the computer, online, or two at one screen" current={section === 'play'} onClick={() => openSection('play')} />
            <MenuItem icon="🎓" label="Learn & practice" desc="Lessons, puzzles, scenarios and replays" current={section === 'learn'} onClick={() => openSection('learn')} />
            <MenuItem icon="📖" label="Decks" desc="Build, import and edit your decks" onClick={onDecks} />
            <MenuItem icon="🎴" label="Collection & packs" desc="Your cards, and boosters to open" onClick={onCollection} />
            <MenuItem icon="📊" label="Meta Lab" desc="The metagame and your testing log" onClick={onMetaLab} />
            <MenuItem icon="⚙" label="Settings" desc="Sound, table view, the computer's pace" onClick={() => setShowSettings(true)} />
            {achvGot > 0 && <MenuItem icon="🏆" label="Achievements" desc={`${achvGot} of ${achvTotal} earned`} onClick={() => setShowAchv(true)} />}
            {isAdmin && onOpenBugs && <MenuItem icon="🐛" label="Bug reports" desc="Admin: review what players reported" onClick={onOpenBugs} />}
          </nav>
          <div className="panel account">
            {username ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span>Signed in as <b>{username}</b> — your decks sync to your account.</span>
                <button onClick={doLogout}>Log out</button>
              </div>
            ) : (
              <div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <b>{authMode === 'register' ? 'Create account' : 'Sign in'}</b>
                  <input value={authUser} onChange={(e) => setAuthUser(e.target.value)} placeholder="username" maxLength={24}
                    onKeyDown={(e) => { if (e.key === 'Enter') void submitAuth() }} />
                  <input type="password" value={authPass} onChange={(e) => setAuthPass(e.target.value)} placeholder="password"
                    onKeyDown={(e) => { if (e.key === 'Enter') void submitAuth() }} />
                  <button onClick={submitAuth} disabled={authBusy || !authUser.trim() || !authPass}>
                    {authBusy ? '…' : authMode === 'register' ? 'Register' : 'Log in'}
                  </button>
                  <button className="linklike" onClick={() => { setAuthMode(authMode === 'register' ? 'login' : 'register'); setAuthMsg(null) }}>
                    {authMode === 'register' ? 'have an account? Sign in' : 'new? Create account'}
                  </button>
                </div>
                {authMsg && <div style={{ color: '#ff9a9a', fontSize: 13, marginTop: 6 }}>{authMsg}</div>}
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>Optional — you can play without an account; signing in saves your decks to the server.</div>
              </div>
            )}
          </div>

        </aside>

        <main className="home-stage">
          {username && !bugsDismissed && (() => {
            const noted = myBugs.filter((b) => b.adminMessages.some((m) => !m.read))
            if (!noted.length) return null
            const label = (k: string) => k === 'solved' ? '✅ Bug solved' : k === 'notbug' ? '🚫 Not a bug' : '👀 Acknowledged'
            return (
              <div className="panel bug-notify" style={{ borderColor: '#caa94a' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <b>🐛 Update{noted.length > 1 ? 's' : ''} on your bug report{noted.length > 1 ? 's' : ''}</b>
                  <button className="linklike" style={{ marginLeft: 'auto' }}
                    onClick={() => { setBugsDismissed(true); void auth.markBugsRead() }}>Dismiss</button>
                </div>
                {noted.map((b) => {
                  const last = [...b.adminMessages].reverse().find((m) => !m.read)!
                  return (
                    <div key={b.id} style={{ fontSize: 13, marginTop: 4 }}>
                      <b>{label(last.kind)}</b> — <span style={{ opacity: 0.8 }}>“{b.message.slice(0, 60)}{b.message.length > 60 ? '…' : ''}”</span>
                      {last.text && <div style={{ opacity: 0.9, marginTop: 2 }}>{last.text}</div>}
                    </div>
                  )
                })}
              </div>
            )
          })()}

          <section className={`home-sec ${section === 'play' ? 'on' : ''}`} data-home-section="play" aria-label="Play">
            <div className="panel home-setup">
              <h2>Your deck</h2>
              <label>
                Player name{' '}
                {username ? (
                  <span title="Signed in — online games use your account name"><b>{username}</b> <span style={{ opacity: 0.6, fontSize: 12 }}>(account)</span></span>
                ) : (
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="name" maxLength={24} />
                )}
              </label>
              <label>
                {preconMode ? 'Precon' : 'Deck'}{' '}
                {preconMode ? (
                  <select data-precon-pick value={myPrecon.id} onChange={(e) => pickPrecon(e.target.value)}>{preconOptions}</select>
                ) : (
                  <select value={deckId} onChange={(e) => setDeckId(e.target.value)}>
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                )}
              </label>
              <div className="clockcfg">
                <label>
                  <input type="checkbox" checked={clockOn} onChange={(e) => setClockOn(e.target.checked)} /> ⏱ Clock
                </label>
                {clockOn && (
                  <>
                    <input type="number" min={0} value={baseMin} onChange={(e) => setBaseMin(Number(e.target.value))} style={{ width: '3.5em' }} /> min
                    <span className="or">+</span>
                    <input type="number" min={0} value={incSec} onChange={(e) => setIncSec(Number(e.target.value))} style={{ width: '3.5em' }} /> s/turn
                    <button onClick={() => { setBaseMin(5); setIncSec(15) }}>5+15</button>
                    <button onClick={() => { setBaseMin(15); setIncSec(30) }}>15+30</button>
                    <button onClick={() => { setBaseMin(30); setIncSec(30) }}>30+30</button>
                  </>
                )}
              </div>
            </div>

            <div className="home-tabs" role="tablist" aria-label="How to play">
              {([['computer', '🤖', 'Vs computer'], ['online', '🌐', 'Online'], ['hotseat', '👥', 'Hotseat']] as const).map(([key, icon, label]) => (
                <button key={key} role="tab" aria-selected={playTab === key} data-home-tab={key} className={playTab === key ? 'on' : ''} onClick={() => setPlayTab(key)}>
                  <span aria-hidden="true">{icon}</span> {label}
                </button>
              ))}
            </div>
            <div className={`panel home-pane ${playTab === 'computer' ? 'on' : ''}`} data-home-pane="computer" role="tabpanel">
              <h2>Play vs Computer</h2>
              <button
                data-precon-mode
                className={preconMode ? 'selected' : ''}
                aria-pressed={preconMode}
                title="Precon mode: play only the official preconstructed decks (Alpha, Beta, Gothic, and Frost Mage vs Lavamancer as work in progress) — vs the Computer, hotseat, and in precon rooms online."
                onClick={() => { setPreconMode(!preconMode); if (!preconMode) setSealedMode(false) }}
              >
                🃏 Precon mode: {preconMode ? 'on' : 'off'}
              </button>
              {preconMode && (
                <label>
                  Your precon{' '}
                  <select data-precon-pick-vs value={myPrecon.id} onChange={(e) => pickPrecon(e.target.value)}>{preconOptions}</select>
                </label>
              )}
              <label>
                Computer's {preconMode ? 'precon' : 'deck'}{' '}
                {preconMode ? (
                  <select data-precon-pick-b value={deck2?.id} onChange={(e) => setPreconBId(e.target.value)}>{preconOptions}</select>
                ) : (
                  <select value={deckBId} onChange={(e) => setDeckBId(e.target.value)}>
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                )}
              </label>
              <label title="Fast = an instant, casual opponent. Thinking = the strong search AI; it plans for up to 30s on its turn (a 'Computer is thinking…' indicator shows while it does — the game stays responsive).">
                Difficulty{' '}
                <select value={botDifficulty} onChange={(e) => setBotDifficulty(e.target.value as 'fast' | 'thinking' | 'claude')}>
                  <option value="fast">🙂 Fast (casual)</option>
                  <option value="thinking">🧠 Thinking (strong)</option>
                  <option value="claude" disabled={!claude?.enabled}>✳ Claude (AI model){claude?.enabled ? '' : ' — not set up'}</option>
                </select>
              </label>
              {botDifficulty === 'claude' && claude?.enabled && (
                <>
                  <p className="claude-hint">Claude ({claude.model}) chooses the computer's moves, with the search bot as its adviser and fallback. Expect 10–20 seconds on its turn; each turn uses your Anthropic API credit.</p>
                  <label title="On: Claude is asked once per turn for the plan of the whole turn; targets, blocks and anything left over go to the search bot (about a quarter of the calls). Off: Claude is asked about everything.">
                    <input type="checkbox" checked={economy} onChange={(e) => { setClaudeEconomy(e.target.checked); setEconomy(e.target.checked) }} /> 💲 Economy: ask Claude once per turn
                  </label>
                </>
              )}
              {claude && !claude.enabled && (
                <p className="claude-hint">Claude opponent: {claude.reason ?? 'not available'}</p>
              )}
              <label title="The computer pauses after each of its actions until you click ▶ Next — a calmer pace to follow along.">
                <input type="checkbox" checked={stepBot} onChange={(e) => setStepBot(e.target.checked)} /> ⏸ Step through the computer's turns
              </label>
              <label title="Optional rule — the player going SECOND (whoever that is at random) is granted the Seer avatar's peek on their first turn (turn 2).">
                <input type="checkbox" checked={secondSeer} onChange={(e) => setSecondSeer(e.target.checked)} /> 🔮 second seer
              </label>
              <button className="home-go" disabled={!deck || !deck2} onClick={() => confirmStart(deck, (d) => onVsBot(d, deck2!, clockConfig(), stepBot, botDifficulty, secondSeer))}>
                Start game vs Computer
              </button>
              <div className="solo-sealed">
                <h3>Sealed practice</h3>
                <p className="claude-hint">Open boosters and build a 24-spell, 12-site deck. The computer opens its own boosters and builds a deck too. Uses the difficulty and options above.</p>
                <label>
                  Set{' '}
                  <select value={sealEdition} onChange={(e) => setSealEdition(e.target.value)}>
                    {['Random', 'Alpha', 'Beta', 'Arthurian Legends', 'Gothic'].map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>×<input type="number" min={1} max={12} value={sealPacks} onChange={(e) => setSealPacks(Math.min(12, Math.max(1, Number(e.target.value) || 6)))} style={{ width: '3.5em' }} /> boosters</label>
                <button data-solo-sealed onClick={() => onSealedSolo(soloSealedCfg())}>🎴 Open boosters and build</button>
                {lastSoloSealed && (
                  <button data-solo-sealed-continue title="Back to your last sealed pool and the deck you built from it, against the same computer deck. Uses the difficulty and options above." onClick={() => onSealedSolo({ ...soloSealedCfg(), edition: lastSoloSealed.cfg.edition, numPacks: lastSoloSealed.cfg.numPacks }, lastSoloSealed)}>
                    ↺ Continue my sealed deck ({lastSoloSealed.cfg.edition} ×{lastSoloSealed.cfg.numPacks})
                  </button>
                )}
              </div>
            </div>

            <div className={`panel home-pane ${playTab === 'online' ? 'on' : ''}`} data-home-pane="online" role="tabpanel">
              <h2>Play online</h2>
              {username && myRooms.length > 0 && (
                <div className="mygames">
                  <b>🎮 Your games — rejoin from anywhere</b>
                  {myRooms.map((r) => (
                    <div key={r.id} className="mygames-row" data-mygame={r.id}>
                      <span className="lobby-who">
                        {r.mode === 'sealed' ? '🎴 ' : r.mode === 'precon' ? '🃏 ' : ''}{r.opponent ? `vs ${r.opponent}` : 'waiting for opponent'}
                        {' · '}{r.inProgress ? 'in progress' : r.mode === 'sealed' ? 'building decks' : 'waiting'}
                      </span>
                      <button onClick={() => { remember(); onOnline('rejoin', username || name || 'Player', null, r.id) }}>↩ Rejoin</button>
                      <button
                        className="mygames-close"
                        title="Close (delete) this room"
                        onClick={async () => {
                          setMyRooms((cur) => cur.filter((x) => x.id !== r.id)) // optimistic
                          await auth.closeRoomById(r.id)
                          refreshRooms()
                        }}
                      >✕</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="online-actions">
                <button
                  className="autobattle"
                  disabled={!deck || preconMode}
                  title={preconMode ? 'Matchmaking is Constructed only — turn off 🃏 Precon mode, or create a precon room' : 'Match with the next player looking for a game (Constructed, clock 25 + 30)'}
                  onClick={() => confirmStart(deck, (d) => {
                    remember()
                    onOnline('matchmake', username || name || 'Player', d)
                  })}
                >
                  ⚔ Find a battle
                </button>
                <span className="or">— or —</span>
                <button onClick={() => setShowRoomOpts(true)}>Create room…</button>
              </div>

              <div className="joincode">
                <span className="or">have a code?</span>
                <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ROOM CODE" maxLength={4} style={{ width: '7em' }} />
                <button
                  disabled={(!deck && !sealedMode) || code.length !== 4}
                  onClick={() => sealedMode
                    ? (remember(), onSealed('join', username || name || 'Player 2', { code }))
                    : confirmStart(deck, (d) => { remember(); onOnline('join', username || name || 'Player 2', d, code) })}
                >
                  Join by code
                </button>
                <button
                  disabled={code.length !== 4}
                  title="Watch a game (no deck needed)"
                  onClick={() => onOnline('spectate', name || 'Spectator', null, code)}
                >
                  👁 Spectate
                </button>
              </div>

              {initialRoomCode && (
                <div className="roominvite" data-room-invite={initialRoomCode}>
                  🔗 You’re invited to a room —{' '}
                  <button
                    disabled={!deck}
                    title={deck ? undefined : 'Pick a deck first'}
                    onClick={() => confirmStart(deck, (d) => { remember(); onOnline('join', username || name || 'Player 2', d, initialRoomCode) })}
                  >
                    Join
                  </button>{' '}
                  <button title="Watch (no deck needed)" onClick={() => onOnline('spectate', name || 'Spectator', null, initialRoomCode)}>👁 Spectate</button>
                </div>
              )}

              <div className="lobby">
                <div className="lobby-head">
                  <b>Public rooms</b>
                  <button onClick={refreshRooms}>⟳ Refresh</button>
                </div>
                {lobbyErr && <div className="jp-hint">{lobbyErr}</div>}
                {rooms === null ? (
                  <p style={{ opacity: 0.6 }}>Loading…</p>
                ) : rooms.length === 0 ? (
                  <p style={{ opacity: 0.6 }}>No public rooms right now — tick “public” and create one, or ⚔ find a battle.</p>
                ) : (
                  <div className="lobby-list" data-lobby>
                    {rooms.map((r) => {
                      const isSealed = r.mode === 'sealed'
                      const isPrecon = r.mode === 'precon'
                      // the deck you'd bring: a precon room always takes a precon (whatever mode you're in), a
                      // constructed room your own deck
                      const joinDeck = isPrecon ? myPrecon : userDeck
                      return (
                      <div key={r.id} className="lobby-row" data-room={r.id}>
                        <span className="lobby-who">{r.origin === 'battle' ? '⚔ ' : ''}{r.host}{r.opponent ? ` vs ${r.opponent}` : ''}</span>
                        <span className={`lobby-mode ${isSealed ? 'sealed' : isPrecon ? 'precon' : 'constructed'}`} title={isSealed ? `Sealed — ${r.sealed?.numPacks ?? '?'}× ${r.sealed?.edition ?? '?'}` : isPrecon ? 'Precon — each player picks an official precon' : 'Constructed (bring your own deck)'}>
                          {isSealed ? `🎴 Sealed` : isPrecon ? '🃏 Precon' : '📖 Constructed'}
                        </span>
                        <span className="lobby-clock" title="Clock (min + s/turn)">⏱ {fmtClockCfg(r.clock)}</span>
                        <span className="lobby-status">{r.inProgress ? 'in progress' : r.joinable ? 'waiting' : 'full'}</span>
                        {r.joinable ? (
                          isSealed ? (
                            <button title="Join this sealed room (no deck needed — you'll open packs)" onClick={() => { remember(); onSealed('join', username || name || 'Player 2', { code: r.id }) }}>
                              Join
                            </button>
                          ) : (
                            <button
                              disabled={!joinDeck}
                              title={joinDeck ? undefined : 'Pick a deck first'}
                              onClick={() => confirmStart(joinDeck, (d) => { remember(); onOnline('join', username || name || 'Player 2', d, r.id) }, isPrecon)}
                            >
                              Join
                            </button>
                          )
                        ) : (
                          <button title="Watch this game (no deck needed)" onClick={() => onOnline('spectate', name || 'Spectator', null, r.id)}>👁 Spectate</button>
                        )}
                      </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className={`panel home-pane ${playTab === 'hotseat' ? 'on' : ''}`} data-home-pane="hotseat" role="tabpanel">
              <h2>Hotseat (two players, one screen)</h2>
              <label>
                Player 2 {preconMode ? 'precon' : 'deck'}{' '}
                {preconMode ? (
                  <select value={deck2?.id} onChange={(e) => setPreconBId(e.target.value)}>{preconOptions}</select>
                ) : (
                  <select value={deckBId} onChange={(e) => setDeckBId(e.target.value)}>
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                )}
              </label>
              <button className="home-go" disabled={!deck || !deck2} onClick={() => confirmStart(deck, (d) => onHotseat(d, deck2!, clockConfig(), secondSeer))}>
                Start hotseat game
              </button>
            </div>
          </section>

          <section className={`home-sec ${section === 'learn' ? 'on' : ''}`} data-home-section="learn" aria-label="Learn and practice">
            <div className="home-cards">
              <button className="home-card home-tutorial" onClick={onTutorial}>
                <span className="hc-icon" aria-hidden="true">🎓</span><b>Learn to play</b>
                <span>15 lessons, one rule at a time, on a real board with a coach</span>
              </button>
              <button className="home-card home-puzzles" onClick={onPuzzles}>
                <span className="hc-icon" aria-hidden="true">🧩</span><b>Puzzles</b>
                <span>Win this turn: one board, one hand, a defender that finds every answer</span>
              </button>
              <button className="home-card" onClick={onScenarios}>
                <span className="hc-icon" aria-hidden="true">🎬</span><b>Scenarios</b>
                <span>Set up a board and play it out, or load one you saved</span>
              </button>
              <button className="home-card" onClick={onWatchReplay}>
                <span className="hc-icon" aria-hidden="true">▶</span><b>Watch a replay</b>
                <span>Step through a saved game move by move</span>
              </button>
            </div>
          </section>
        </main>
      </div>

      <footer className="home-foot">
        <div className="disclaimer">
          <p>
            Realmforge is an unofficial, non-commercial fan project. It is not affiliated
            with, endorsed by, sponsored by, or associated with Erik's Curiosa Ltd, Curiosa, or
            Sorcery: Contested Realm.
          </p>
          <p>
            All card names, artwork, game rules, and related marks are the property of Erik's
            Curiosa Ltd and used under nominative fair use to enable community play.
          </p>
          <p>
            Card statistics used by the computer opponents: data from{' '}
            <a href="https://playsorceryonline.com/" target="_blank" rel="noreferrer noopener">Play Sorcery Online</a>.
          </p>
          <p>
            Games against the computer may be saved (decks and moves only, no account or personal details) to find
            rules mistakes and improve the computer opponents.
          </p>
        </div>

      </footer>
    </div>
  )
}

/** One entry of the home menu: an icon, a name and a line on what it opens. `current` marks the open section. */
function MenuItem({ icon, label, desc, current, onClick }: { icon: string; label: string; desc: string; current?: boolean; onClick: () => void }) {
  return (
    <button className={`home-mi ${current ? 'on' : ''}`} aria-current={current ? 'page' : undefined} onClick={onClick}>
      <span className="mi-icon" aria-hidden="true">{icon}</span>
      <span className="mi-text"><b>{label}</b><small>{desc}</small></span>
      <span className="mi-chev" aria-hidden="true">›</span>
    </button>
  )
}
