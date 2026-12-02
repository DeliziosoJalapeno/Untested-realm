import { useEffect, useMemo, useRef, useState } from 'react'
import {
  applyAction,
  applyAchievements,
  createGame,
  featuredDecks,
  viewFor,
  actingSeatFor,
  settleClock,
  runningSeat,
  flagFall,
  evaluate,
  DEFAULT_WEIGHTS,
  type Action,
  type ClockConfig,
  type DeckList,
  type GameState,
  type PlayerId,
  type PlayerView,
  migrateLegacyKeywords,
  generateSealedPacks,
  aggregatePool,
  buildSealedDeck,
  validateSealedDeck,
  autofillSealedDeck,
  type PackEditionChoice,
} from '@sorcery/shared'
import { Net, type ServerMsg, type SealedStateMsg, type SealedConfig } from './net'
import { botAction, botNeedsToAct, botActionKey } from './bot'
import { searchBotAction, DEFAULT_SEARCH } from './bot_search'
import type { BotReply, BotRequest } from './bot.worker'
import { useMobileMode } from './mobile'
import Home from './components/Home'
import DeckBuilder from './components/DeckBuilder'
import CollectionPage from './components/CollectionPage'
import ScenariosPage from './components/ScenariosPage'
import TutorialPage from './components/TutorialPage'
import TutorialCoach, { type CoachState } from './components/TutorialCoach'
import { lessonById, LESSONS } from './tutorial/lessons'
import { puzzleById, PUZZLES } from './puzzle/puzzles'
import PuzzlePage from './components/PuzzlePage'
import { gate, advance, next as tutNext, runFoe, coachToAct } from './tutorial/runner'
import { markLessonDone, markPuzzleSolved } from './tutorial/progress'
import { claudeBotAction, claudeQuick, claudeDefers, claudeSpent, askServer, resetClaudeBot, dropClaudePlan, claudeUsage, claudeJournal, claudeStatus, askGameReview, type ClaudeAnalysis } from './claude_bot'
import { buildReport, reportText, type GameReport } from './game_report'
import SealedDeckbuild from './components/SealedDeckbuild'
import Game from './components/Game'
import ReplayViewer from './components/ReplayViewer'
import ReplaysPage from './components/ReplaysPage'
import MetaLabPage from './components/MetaLabPage'
import { autoLogBotGame } from './testingLog'
import { describeTakeBack, type TakeBack } from './takeBack'
import { relabelCoords } from './coords'
import BugsAdminPage from './components/BugsAdminPage'
import { startReplay, type ReplayRecord } from './replay'
import { emptyUndoHistory, popUndo, pushUndo, type UndoHistory } from './undoHistory'
import { loadCollection, ownedCopies, ripEriksCuriosa, syncCollectionOnSignIn, clearCollectionOnLogout, keepSealedPool } from './collection'
import { markUnlocked, syncAchievementsOnSignIn, clearAchievementsOnLogout } from './achievements'
import { AchievementToasts } from './components/Achievements'
import * as auth from './auth'
import { CHAT_BUBBLE_MS } from './chatPhrases'
import { sfx } from './sfx'
import { getSetting } from './settings'
import { extendTrail, type BotTrail } from './botTrail'

export interface Session {
  kind: 'online' | 'hotseat' | 'bot'
  seat: PlayerId | null
  view: PlayerView | null
  roomCode?: string
  send: (action: Action) => void
  /** ask to roll back the last action (opponent must approve online) */
  requestUndo?: () => void
  /** online: ask the opponent for permission to use the editor (game-state tools) */
  requestEditor?: () => void
  /** online: send a canned chat phrase (relayed to both seats + spectators) */
  sendChat?: (msg: string) => void
  /** local games (hotseat / vs-computer): save a replay of the game to your account */
  onSaveReplay?: (name: string, isPublic: boolean) => Promise<void>
  /** report a bug mid-game: captures the replay-so-far + a scenario snapshot (online = server-side) */
  onReportBug?: (msg: string) => Promise<void> | void
  /** local games on your own machine: mark this moment for review (with a note) and write the game to
   *  the match archive now. Resolves to the saved file's name. */
  onFlagForReview?: (note: string) => Promise<string>
  /** online creator, before an opponent joins: change your deck and/or the room clock */
  updateRoom?: (deck: DeckList, clock: ClockConfig | null) => void
  /** online: has the opponent granted this seat editor access? (always true offline) */
  editorAllowed?: boolean
  /** 'standard' bring-your-own-deck vs 'sealed' open-packs-and-build */
  mode?: 'standard' | 'sealed' | 'precon'
  /** suppress secret achievements for this session (scenario sandboxes — any board is constructible,
   *  so unlocks there would be trivially cheatable). Earned only in vs-computer / vs-player / hotseat. */
  noAchv?: boolean
  /** sealed only: push your in-progress deck + Ready flag during deckbuild */
  sealedSubmit?: (deck: DeckList, ready: boolean) => void
  /** a tutorial lesson is running in this (vs-computer) session — the coach drives seat 1 */
  tutorial?: boolean
  /** hotseat/bot only: the full local state */
  local?: GameState
  /** bot only: pause after each bot action and wait for a manual "Next" click
   *  (kinder pace for players who find the real-time bot hard to follow) */
  stepBot?: boolean
  /** bot only: 'fast' = the instant procedural opponent; 'thinking' = the strong search bot, which
   *  plans in a Web Worker (see bot.worker.ts) while a "computer is thinking" indicator shows. */
  botDifficulty?: 'fast' | 'thinking' | 'claude'
  /** what the button on the game-over panel says (default: Back to menu) */
  leaveLabel?: string
  /** the game-over screen's ↻ Rematch: the same decks and settings again, freshly shuffled (games on this device) */
  onRematch?: () => void
  // ---- rematch (online): the post-game "play again?" offer + the deck-selection lobby ----
  /** answer the offer (both seats yes → rematch starts from deck selection) */
  rematchVote?: (yes: boolean) => void
  /** submit this seat's deck in the rematch deck-selection lobby */
  rematchDeck?: (deck: DeckList) => void
  /** wall-clock ms the current offer expires; null/absent = no open offer */
  rematchDeadline?: number | null
  /** this seat has voted yes */
  rematchYou?: boolean
  /** the opponent has voted yes */
  rematchOpp?: boolean
  /** true while the room is back at DECK SELECTION for an agreed rematch (view === null) */
  rematchLobby?: boolean
  /** a constructed game against the computer: both decks and when it began, for Meta Lab's matchup panel
   *  and the game-over testing-log entry (seat 0 is the player) */
  matchup?: { decks: [DeckList, DeckList]; startedAt: number }
}

export function newDeckId(): string {
  return (crypto as any).randomUUID ? crypto.randomUUID() : `d${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// ---- online room persistence + URL (survives reload, tab close, and drops) ----
// The rejoin credential lives in localStorage (survives closing the tab, unlike
// sessionStorage) and the room lives in the URL as /room/<CODE> (shareable +
// bookmarkable + the source of truth on reload).
const ROOM_KEY = 'sorcery-room'
interface StoredRoom { id: string; code: string; token: string; seat: PlayerId }
function saveRoom(r: StoredRoom): void { localStorage.setItem(ROOM_KEY, JSON.stringify(r)) }
function loadRoom(): StoredRoom | null {
  try { const r = JSON.parse(localStorage.getItem(ROOM_KEY) ?? 'null'); return r?.id && r?.token ? r : null } catch { return null }
}
function clearRoom(): void { localStorage.removeItem(ROOM_KEY) }
/** the room id (UUID) from a /room/<id> URL, or null */
export function roomCodeFromUrl(): string | null {
  const m = location.pathname.match(/^\/room\/([0-9a-fA-F-]{8,40})\/?$/)
  return m ? m[1].toLowerCase() : null
}
function setRoomUrl(code: string): void {
  if (roomCodeFromUrl() !== code) history.replaceState(null, '', `/room/${code}`)
  gameHref = location.pathname + location.search
}
function clearRoomUrl(): void {
  if (location.pathname.startsWith('/room/')) history.replaceState(null, '', '/')
  gameHref = location.pathname + location.search
}
/** the address the game screen is showing — remembered so the Back-button guard (see App) can put it
 *  back after the browser's Back popped its history entry. */
let gameHref: string | null = null

/** playing a CARD (a spell/minion/aura/artifact cast, or a site play) — the only
 *  actions that arm the "↩ Go back" free-undo on their first prompt. */
// activated abilities that are held TENTATIVELY (tentativePlay) and may be backed out of freely until
// they commit — their prompts get the same "↩ Go back" free-undo as a card play.
const TENTATIVE_ACTIVATE_ABILITIES = new Set(['animate', 'zeal'])
function isCardPlay(a: Action): boolean {
  return a.t === 'castSpell' || (a.t === 'avatarSite' && a.mode === 'play')
    || (a.t === 'activate' && TENTATIVE_ACTIVATE_ABILITIES.has(a.ability))
}
/** every deck carries a stable id; starters get a deterministic one */
function ensureDeckId(d: DeckList): DeckList {
  if (d.id) return d
  return { ...d, id: featuredDecks.some((s) => s.name === d.name) ? `starter:${d.name}` : newDeckId() }
}
function isStarter(d: DeckList): boolean {
  return featuredDecks.some((s) => s.name === d.name)
}
function localCustomDecks(): DeckList[] {
  try { return (JSON.parse(localStorage.getItem('sorcery-decks') ?? '[]') as DeckList[]) } catch { return [] }
}
function writeCustom(custom: DeckList[]): void {
  localStorage.setItem('sorcery-decks', JSON.stringify(custom))
}

export function loadDecks(): DeckList[] {
  let custom = localCustomDecks()
  // backfill ids on legacy decks and persist them once, so ids stay stable
  let changed = false
  custom = custom.map((d) => {
    if (!d.id) { changed = true; return ensureDeckId(d) }
    // A custom deck must never carry a `starter:` id — only the built-in starters
    // do. One that does is a legacy artifact of editing+renaming a starter; it
    // collides with the real starter in the picker (two options, same value, so
    // selecting one routes to the other). Remint it into its own distinct id.
    if (d.id.startsWith('starter:')) { changed = true; return { ...d, id: newDeckId() } }
    return d
  })
  if (changed) writeCustom(custom)
  const names = new Set(custom.map((d) => d.name))
  const starters = featuredDecks.filter((d) => !names.has(d.name)).map(ensureDeckId)
  // pickers show YOUR decks first (alphabetical), then the built-in default decks (alphabetical)
  const byName = (a: DeckList, b: DeckList) => a.name.localeCompare(b.name)
  return [...custom.slice().sort(byName), ...starters.slice().sort(byName)]
}

/** save ONE deck (granular): upsert into local storage by id, and — when signed
 *  in — to the account via PUT /api/decks/<id>. Returns the deck with its id. */
export function saveDeck(deck: DeckList): DeckList {
  let d = ensureDeckId(deck)
  if (isStarter(d)) return d // built-in starter — nothing to persist
  // A deck derived from a starter still carries that starter's `starter:<name>`
  // id. Persisting under it makes the saved deck collide with the built-in
  // starter in the picker. Mint a fresh id so an edited/renamed starter becomes
  // its own distinct custom deck instead of shadowing the original.
  if (d.id?.startsWith('starter:')) d = { ...d, id: newDeckId() }
  writeCustom([...localCustomDecks().filter((x) => x.id !== d.id), d])
  if (auth.isSignedIn()) void auth.pushDeck(d).catch(() => { /* offline / stale */ })
  return d
}
/** delete ONE deck by id (local + account) */
export function deleteDeckById(id: string): void {
  writeCustom(localCustomDecks().filter((x) => x.id !== id))
  if (auth.isSignedIn()) void auth.deleteDeck(id).catch(() => { /* offline / stale */ })
}
/** bulk save (used by the first-sign-in migration) */
export function saveDecks(decks: DeckList[]): void {
  const custom = decks.filter((d) => !isStarter(d)).map(ensureDeckId)
  writeCustom(custom)
  if (auth.isSignedIn()) void auth.pushDecks(custom).catch(() => { /* offline / stale */ })
}

/** on sign-in, reconcile local and server decks: the account is the source of
 *  truth, but if it has none yet we migrate this browser's decks up. */
export async function syncDecksOnSignIn(): Promise<void> {
  const server = await auth.fetchDecks()
  if (server.length > 0) {
    writeCustom(server.filter((d) => !isStarter(d)).map(ensureDeckId))
  } else {
    const local = localCustomDecks().map(ensureDeckId)
    if (local.length > 0) await auth.pushDecks(local)
  }
}

/** a deck built in collection mode fetches from the player's owned pool; wire that
 *  owned pool into the deck's `collection` so in-game fetch effects (Silver Bullet,
 *  Toolbox…) draw from it. Other decks keep whatever collection they define. */
function withCollection(deck: DeckList): DeckList {
  if (!deck.fromCollection) return deck
  const col = loadCollection()
  const rec: Record<string, number> = {}
  for (const name of Object.keys(col.cards)) {
    const n = ownedCopies(col, name)
    if (n > 0) rec[name] = n
  }
  return { ...deck, collection: rec }
}

/** "3m 07s" / "45s" countdown for the restart banner */
function fmtRestart(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(s / 60)
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

/** sealed practice against the computer: what was asked for on the home page */
export interface SoloSealedCfg { edition: string; numPacks: number; difficulty: 'fast' | 'thinking' | 'claude'; clock: ClockConfig | null; stepBot: boolean; secondSeer: boolean }
export const SOLO_SEALED_KEY = 'sealed-solo:last'

export default function App() {
  // /meta opens the Meta Lab directly, so a team can keep it in its own browser tab
  const [page, setPage] = useState<'home' | 'decks' | 'game' | 'collection' | 'scenarios' | 'replays' | 'replay' | 'bugs' | 'tutorial' | 'puzzles' | 'sealed-solo' | 'meta'>(() => (/^\/meta\/?$/.test(location.pathname) ? 'meta' : 'home'))
  const [replayData, setReplayData] = useState<ReplayRecord | null>(null)
  // where the full-screen replay viewer returns on leave — the replay list, or the admin bugs panel
  const [replayReturn, setReplayReturn] = useState<'replays' | 'bugs'>('replays')
  const [session, setSession] = useState<Session | null>(null)
  const [username, setUsername] = useState<string | null>(auth.getUsername())
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (error) sfx('error') }, [error]) // the red message gets the error chime
  const [searching, setSearching] = useState(false) // autobattle: waiting for an opponent
  const [undoAsk, setUndoAsk] = useState<string | null>(null)
  // a take-back on this device, waiting for the player's yes (see askLocalUndo)
  const [takeBack, setTakeBack] = useState<TakeBack | null>(null)
  const [editorAsk, setEditorAsk] = useState<string | null>(null)
  const [sealed, setSealed] = useState<SealedStateMsg | null>(null) // sealed deckbuild phase
  // live chat bubbles: a player's canned phrase shows on the board for CHAT_BUBBLE_MS then self-removes
  const [chatMsgs, setChatMsgs] = useState<{ id: number; from: string; text: string }[]>([])
  const chatIdRef = useRef(0)
  const pushChat = (from: string, text: string) => {
    const id = ++chatIdRef.current
    setChatMsgs((cur) => [...cur, { id, from, text }])
    setTimeout(() => setChatMsgs((cur) => cur.filter((c) => c.id !== id)), CHAT_BUBBLE_MS)
  }
  const netRef = useRef<Net | null>(null)
  // matchmaking runs on its OWN socket, independent of any room session (netRef), so you can create /
  // hold a room AND stay in the find-a-battle queue. On a pairing it's promoted to the room session.
  const matchRef = useRef<Net | null>(null)
  const leavingRef = useRef(false) // true while deliberately leaving a room (suppresses reconnect toast)
  // a shared /room link opened without a matching seat token → prefill Home's join box.
  // Computed synchronously so Home mounts already prefilled (its `code` state seeds once).
  const [pendingJoin, setPendingJoin] = useState<string | null>(() => {
    const urlId = roomCodeFromUrl()
    const stored = loadRoom()
    return urlId && !(stored && stored.id === urlId) ? urlId : null
  })
  // true while a just-played card's FIRST prompt is open → its "↩ Go back" free undo
  // is available (armed on a card play, disarmed on any answer/other action).
  const [playPending, setPlayPending] = useState(false)
  // true while we're inside a TENTATIVE-ACTIVATE flow (Animist, Persecutor): the "↩ Go back" stays
  // available across ALL its prompts (not just the first), since nothing commits until the end.
  const tentFlowRef = useRef(false)
  const localHistory = useRef<UndoHistory>(emptyUndoHistory()) // take-backs, in step with the replay (undoHistory.ts)
  // chess clock (local modes only — online is server-authoritative): last wall-clock
  // ms we charged the running seat; `clockNow` just drives a 4Hz display re-render.
  const localClockTick = useRef(0)
  const viewAtRef = useRef(0) // when the latest online view arrived (for smooth extrapolation)
  const [clockNow, setClockNow] = useState(0)
  const [decksRev, setDecksRev] = useState(0) // bump to force Home to re-read decks after a server sync
  // site-wide "server restarting soon" notice (polled on every page); a top-center banner
  const [restartAt, setRestartAt] = useState<number | null>(null)
  const [restartNow, setRestartNow] = useState(Date.now())
  const [restartDismissed, setRestartDismissed] = useState<number | null>(null)
  // site-wide generic message (scripts/send-message.sh); dismissing hides THIS message (keyed by its expiry)
  const [siteMsg, setSiteMsg] = useState<{ text: string; until: number } | null>(null)
  const [siteMsgDismissed, setSiteMsgDismissed] = useState<number | null>(null)

  // on load: if a token is stored, confirm it's still valid and pull the account's decks
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const me = await auth.fetchMe()
      if (cancelled) return
      setUsername(me)
      if (me) {
        try { await syncDecksOnSignIn() } catch { /* offline / stale */ }
        try { await syncCollectionOnSignIn(me) } catch { /* offline / stale */ }
        if (!cancelled) setDecksRev((r) => r + 1)
      }
    })()
    return () => { cancelled = true }
  }, [])

  // poll the site-wide restart notice on EVERY page (there's no ws when just browsing),
  // and tick a 1s countdown while one is pending.
  useEffect(() => {
    let stop = false
    const poll = () => { void auth.fetchAnnounce().then((a) => { if (!stop) { setRestartAt(a.deadline); setSiteMsg(a.message) } }).catch(() => { /* offline */ }) }
    poll()
    const id = setInterval(poll, 5000)
    return () => { stop = true; clearInterval(id) }
  }, [])
  useEffect(() => {
    if (!restartAt) return
    setRestartNow(Date.now())
    const id = setInterval(() => setRestartNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [restartAt])

  // called by Home after a successful login/register (user) or logout (null)
  async function onAuth(user: string | null) {
    setUsername(user)
    if (user) {
      try { await syncDecksOnSignIn() } catch { /* offline */ }
      try { await syncCollectionOnSignIn(user) } catch { /* offline */ }
      try { await syncAchievementsOnSignIn(user) } catch { /* offline */ }
    } else {
      clearCollectionOnLogout() // don't leave the previous account's cards in this browser
      clearAchievementsOnLogout()
    }
    setDecksRev((r) => r + 1)
  }
  // Live handle on the mutable local GameState. The engine mutates it in place,
  // so we drive applyAction OUTSIDE the setSession updater and keep this ref as
  // the source of truth. (setSession updaters must be pure — React StrictMode
  // double-invokes them in dev, which double-applied every action and produced
  // spurious "That is not the active prompt" errors on the phantom second run.)
  const localRef = useRef<GameState | null>(null)
  // live replay recording for the current LOCAL game (hotseat / vs-computer); null online or when off
  const recordingRef = useRef<ReplayRecord | null>(null)
  // local match archive (see archiveLocalGame): moments flagged for review, the bot difficulty, and
  // whether the finished game has been written yet
  const reviewFlagsRef = useRef<{ at: number; turn: number; note: string }[]>([])
  const archiveDifficultyRef = useRef<string | null>(null)
  const archivedEndRef = useRef(false)
  const savedReplayIdRef = useRef<string | null>(null) // reused across re-saves so one game = one DB entry
  // ONLINE replays are recorded server-side and handed to both seated players at game-over (rides in
  // synced state). We hold the received record + a stable save id (one online game = one DB entry).
  const onlineReplayRef = useRef<ReplayRecord | null>(null)
  const onlineReplayIdRef = useRef<string | null>(null)

  // ── "Thinking" bot: the strong search runs in a Web Worker so its (up to 30s) planning never blocks
  //    the UI. A persistent worker keeps the search's turn-plan cache warm across messages. ──
  const botWorkerRef = useRef<Worker | null>(null)
  const botWorkerDeadRef = useRef(false) // the worker failed once: answer on the page from now on
  const botPendingRef = useRef<BotRequest | null>(null) // the request the worker has not answered yet
  const botWatchdogRef = useRef<number | null>(null)
  const [botNote, setBotNote] = useState<string | null>(null)
  const botBusyRef = useRef(false) // a request is out to the worker; don't dispatch another
  const botReqIdRef = useRef(0) // stamps each request; a reply with a stale id (undo/leave) is ignored
  const botThinkTimerRef = useRef<number | null>(null) // delays the spinner so instant plan-replays don't flash it
  // anti-loop ward: main-phase actions the bot took THIS turn that left its score unchanged. Such an
  // action is EXCLUDED from the bot's next search (botAction skips it), so it picks the next-best move
  // instead of re-taking a score-neutral action forever. Cleared when the bot's turn ends.
  const botBannedRef = useRef<Set<string>>(new Set())
  const [botThinking, setBotThinking] = useState(false)
  // the computer's last turn, kept on the board (botTrail.ts); a ref too, because the diff must be taken
  // the moment each action lands — the live state keeps changing under a pending setState
  const botTrailRef = useRef<BotTrail | null>(null)
  const [botTrail, setBotTrail] = useState<BotTrail | null>(null)
  // ⚙ Computer's pace: the card the computer is about to play, lifted out of its hand for a moment
  const [botLift, setBotLift] = useState<'spell' | 'site' | null>(null)
  const botStagingRef = useRef(false) // a lifted card is on its way: don't start another action meanwhile
  const botStageGenRef = useRef(0) // stamps each lift; an undo / new game / leave drops a pending one
  // the Claude opponent: its one-line plan for the turn, and whether its last move was really Claude's
  const [claudeNote, setClaudeNote] = useState<{ text: string; fallback: boolean } | null>(null)
  // after a game against the computer: the engine report and Claude's written review (see afterGame)
  const [gameReview, setGameReview] = useState<{ text: string; pending: boolean } | null>(null)
  const postGameRef = useRef<{ report?: GameReport; review?: string }>({})
  const [archiveNote, setArchiveNote] = useState<string | null>(null) // why the finished game could not be saved
  // sealed practice against the computer: the deck-building screen (see startSealedSolo)
  const [soloSealed, setSoloSealed] = useState<{ cfg: SoloSealedCfg; seed: number; botSeed: number; packs: string[][]; pool: Record<string, number>; botDeck: DeckList; deck: DeckList | null } | null>(null)
  /** the worker request whose answer is the search bot's SUGGESTION for Claude (not a move to play) */
  const claudeWaitRef = useRef<number | null>(null)

  // ── secret achievements: unlocks earned mid-game surface as dismissable toasts ──
  const [achvToasts, setAchvToasts] = useState<{ key: number; id: string }[]>([])
  const achvToastKey = useRef(0)
  // UI-awarded achievements (e.g. "Paint supremacy" from the homepage-quality toggle) announce
  // themselves via a window event so they surface the same toast as in-game unlocks.
  useEffect(() => {
    const onEarned = (e: Event) => {
      const ids = (e as CustomEvent).detail as string[]
      if (ids?.length) setAchvToasts((cur) => [...cur, ...ids.map((id) => ({ key: achvToastKey.current++, id }))])
    }
    window.addEventListener('achv-earned', onEarned)
    return () => window.removeEventListener('achv-earned', onEarned)
  }, [])

  function ensureBotWorker(): Worker {
    if (!botWorkerRef.current) {
      const w = new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<BotReply>) => onBotReply(e.data)
      // the worker's file could not be loaded (most often: the site was updated while this tab was open,
      // so the file this page asks for is gone) or it crashed — without this the game waited for ever
      w.onerror = (ev) => { ev.preventDefault?.(); botWorkerDown('could not start') }
      botWorkerRef.current = w
    }
    return botWorkerRef.current
  }

  /** Hand a position to the search worker, with a watchdog in case no answer ever comes. */
  function askBotWorker(req: BotRequest) {
    if (botWatchdogRef.current !== null) clearTimeout(botWatchdogRef.current)
    botPendingRef.current = req
    if (botWorkerDeadRef.current) { window.setTimeout(() => botInline(req), 0); return }
    botWatchdogRef.current = window.setTimeout(() => botWorkerDown('stopped answering'), req.timeBudgetMs + 20000)
    try { ensureBotWorker().postMessage(req) } catch { botWorkerDown('could not start') }
  }

  /** The worker is unusable: answer the waiting request (and every later one) on the page itself. */
  function botWorkerDown(why: string) {
    if (botWatchdogRef.current !== null) { clearTimeout(botWatchdogRef.current); botWatchdogRef.current = null }
    botWorkerRef.current?.terminate()
    botWorkerRef.current = null
    botWorkerDeadRef.current = true
    setBotNote(`The computer's planner ${why}, so it is running in a simpler mode. This usually means the site was updated while this tab was open: reload the page when convenient (a reload ends the current game).`)
    const req = botPendingRef.current
    if (req) botInline(req)
  }

  /** The worker's job done on the page: a short search (the page freezes while it runs, so keep it brief). */
  function botInline(req: BotRequest) {
    if (botPendingRef.current !== req) return
    let action: Action | undefined
    try {
      const g = JSON.parse(req.state) as GameState
      try { action = searchBotAction(g, req.seat, { ...DEFAULT_SEARCH, timeBudgetMs: 1200, banned: req.banned?.length ? new Set(req.banned) : undefined }) }
      catch { action = botAction(g, req.seat) }
    } catch { /* answered below as "no action" */ }
    onBotReply({ id: req.id, action })
  }

  function onBotReply(data: BotReply) {
    {
      {
        const e = { data }
        if (botWatchdogRef.current !== null) { clearTimeout(botWatchdogRef.current); botWatchdogRef.current = null }
        botPendingRef.current = null
        const { id, action, error } = e.data
        // Claude difficulty: this is the search bot's suggestion — pass it on to Claude, stay busy
        if (claudeWaitRef.current === id) {
          claudeWaitRef.current = null
          void finishClaudeMove(id, error || !action ? null : action, e.data.outcomes ? { line: e.data.line ?? [], outcomes: e.data.outcomes, pass: e.data.pass ?? null } : null)
          return
        }
        botBusyRef.current = false
        if (botThinkTimerRef.current !== null) { clearTimeout(botThinkTimerRef.current); botThinkTimerRef.current = null }
        setBotThinking(false)
        if (id !== botReqIdRef.current) return // superseded by an undo / new game / leave — drop it
        const local = localRef.current
        if (!local || !botNeedsToAct(local, 1)) return
        playBotAction(local, error || !action ? { t: 'endTurn' } : action)
      }
    }
  }

  /** Claude difficulty, second half: with the search bot's suggestion in hand, ask Claude (through the
   *  server) and play its move. Any failure plays the suggestion instead. */
  async function finishClaudeMove(id: number, suggestion: Action | null, analysis: ClaudeAnalysis | null) {
    const before = localRef.current
    if (!before || id !== botReqIdRef.current) return
    const r = await claudeBotAction(before, 1, suggestion, askServer, 75000, analysis)
    if (id !== botReqIdRef.current) return // superseded by an undo / new game / leave
    botBusyRef.current = false
    if (botThinkTimerRef.current !== null) { clearTimeout(botThinkTimerRef.current); botThinkTimerRef.current = null }
    setBotThinking(false)
    if (r.source === 'fallback') { if (r.note) setClaudeNote({ text: `${r.note} — the search bot played this move.`, fallback: true }) }
    else if (r.note) setClaudeNote({ text: r.note, fallback: false })
    const local = localRef.current
    if (!local || !botNeedsToAct(local, 1)) return
    playBotAction(local, r.action)
  }

  /** A file with this game's Claude decisions (what it was shown, what it chose, what the engine would have
   *  played) and the game log — the hosted site keeps nothing, so this is how a game gets reviewed. */
  function downloadClaudeLog() {
    const g = localRef.current
    const data = {
      savedAt: new Date().toISOString(),
      result: !g ? null : g.winner === null ? 'unfinished' : g.winner === 1 ? 'Claude won' : g.winner === 0 ? 'Claude lost' : 'draw',
      turn: g?.turn ?? null,
      usage: claudeUsage(),
      decisions: claudeJournal(),
      gameLog: (g?.log ?? []).map((l) => l.msg),
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `claude-game-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  /** invalidate any in-flight worker computation (its reply will be dropped) and clear the spinner. */
  function invalidateBotThink() {
    if (botWatchdogRef.current !== null) { clearTimeout(botWatchdogRef.current); botWatchdogRef.current = null }
    botPendingRef.current = null
    claudeWaitRef.current = null
    dropClaudePlan() // an undo makes Claude's queued plan stale
    botReqIdRef.current++
    botBusyRef.current = false
    botStageGenRef.current++ // a card the computer was lifting is put back
    botStagingRef.current = false
    setBotLift(null)
    if (botThinkTimerRef.current !== null) { clearTimeout(botThinkTimerRef.current); botThinkTimerRef.current = null }
    setBotThinking(false)
  }

  /** tear down the worker (fresh module state — and thus a fresh plan cache — for the next bot game). */
  function disposeBotWorker() {
    invalidateBotThink()
    botTrailRef.current = null // a new game / leaving: last game's marks go too (an undo keeps them)
    setBotTrail(null)
    botWorkerRef.current?.terminate()
    botWorkerRef.current = null
  }

  /** apply one resolved bot action (seat 1) with the same legal-fallback ladder used everywhere. */
  const botScore = (s: GameState): number => { try { return evaluate(s, 1, DEFAULT_WEIGHTS) } catch { return 0 } }
  /** ⚙ Computer's pace "At the table" / "Relaxed": before the computer plays a card from its hand, the back
   *  of that card rises out of its hand for a moment (PlayerBar's hand-lift), like a person across the
   *  table, and THEN it lands. Everything else — and every action on "Quick" or in step-through mode —
   *  is applied at once. */
  function playBotAction(local: GameState, action: Action) {
    const pace = getSetting('tablePace')
    const fromHand = (id: string) => local.players[1].hand.includes(id)
    const lift: 'spell' | 'site' | null =
      action.t === 'castSpell' && fromHand(action.cardId) ? 'spell'
      : action.t === 'avatarSite' && action.mode === 'play' && fromHand(action.cardId) ? 'site'
      : null
    if (!lift || pace === 'quick' || session?.stepBot) { applyBotAction(local, action); return }
    const gen = ++botStageGenRef.current
    botStagingRef.current = true
    setBotLift(lift)
    window.setTimeout(() => {
      if (gen !== botStageGenRef.current) return // put back: undo / new game / leave
      botStagingRef.current = false
      setBotLift(null)
      if (localRef.current !== local || !botNeedsToAct(local, 1)) return
      applyBotAction(local, action)
    }, pace === 'relaxed' ? 1300 : 800)
  }

  function applyBotAction(local: GameState, action: Action) {
    // ANTI-LOOP WARD (main-phase actions only — prompts have their own guard): measure the bot's score
    // before and after; if a main action leaves the score UNCHANGED, exclude it from the bot's search
    // for the rest of this turn (below) so it can't be re-taken in a loop.
    const isMain = action.t !== 'prompt' && action.t !== 'endTurn' && local.prompts.length === 0 && local.phase === 'main'
    const scoreBefore = botScore(local)
    const snapshot = JSON.stringify(local)
    const res = applyAction(local, 1, action)
    let applied: Action = action // the action actually applied — recorded for replay fidelity
    if (!res.ok) {
      const fallback: Action = local.prompts[0]?.player === 1
        ? { t: 'prompt', promptId: local.prompts[0].id, choice: null }
        : local.phase === 'mulligan'
          ? { t: 'keepHand' }
          : { t: 'endTurn' }
      const res2 = applyAction(local, 1, fallback)
      applied = fallback
      if (!res2.ok) { applyAction(local, 1, { t: 'concede' }); applied = { t: 'concede' } }
    }
    recordingRef.current?.actions.push({ seat: 1, action: applied }) // for replay
    // what this action changed, kept on the board as the computer's last turn (⚙ Mark the computer's last turn)
    try {
      botTrailRef.current = extendTrail(botTrailRef.current, JSON.parse(snapshot), local, applied, 1)
      setBotTrail(botTrailRef.current)
    } catch { /* cosmetic */ }
    archiveIfOver(local)
    // if this main action didn't move the bot's score, BAN it from the bot's search for the rest of
    // the turn (so it isn't re-picked in a loop). endTurn clears the ban set for the next turn.
    if (action.t === 'endTurn') botBannedRef.current.clear()
    else if (isMain && botScore(local) === scoreBefore) botBannedRef.current.add(botActionKey(action))
    // the bot's move may earn the human an observer achievement (e.g. "Roll sanity")
    try { applyAchievements(JSON.parse(snapshot), local, 1, action) } catch { /* cosmetic */ }
    bumpSession()
  }

  /** publish a re-render for an in-place local mutation (pure updater). */
  function bumpSession() {
    setSession((cur) => (cur ? { ...cur } : cur))
  }

  /** Charge the running seat for elapsed real time (local modes). Returns true if
   *  a flag fell (the game just ended on time) so callers can stop. */
  function chargeLocalClock(): boolean {
    const local = localRef.current
    if (!local?.clock || local.phase === 'over') return false
    const now = Date.now()
    const seat = runningSeat(local)
    settleClock(local, localClockTick.current, now)
    localClockTick.current = now
    if (seat !== null && local.clock.remaining[seat] <= 0) {
      flagFall(local, seat)
      return true
    }
    return false
  }

  /** apply one local action as `actor`, mutating localRef in place, then render. */
  function runLocal(actor: PlayerId, action: Action): boolean {
    const local = localRef.current
    if (!local) return false
    if (chargeLocalClock()) { bumpSession(); return false } // flag fell first
    const snapshot = JSON.stringify(local)
    const result = applyAction(local, actor, action)
    if (!result.ok) {
      setError(result.error ?? 'Illegal action')
      return false
    }
    if (!session?.noAchv) { try { applyAchievements(JSON.parse(snapshot), local, actor, action) } catch { /* cosmetic */ } }
    const recBefore = recordingRef.current?.actions.length ?? 0
    recordingRef.current?.actions.push({ seat: actor, action }) // for replay
    archiveIfOver(local)
    pushLocalHistory0(snapshot, recBefore)
    bumpSession()
    return true
  }

  // clear transient errors after a few seconds
  useEffect(() => {
    if (!error) return
    const id = setTimeout(() => setError(null), 6000)
    return () => clearTimeout(id)
  }, [error])

  // ✂ Erik's Curiosa permanence: if MY collection deck rips it, that copy is gone forever
  const myDeckFromCollection = useRef(false)
  const lastRipHandled = useRef('')
  useEffect(() => {
    const view = session?.kind === 'online' ? session.view : hotseatView
    if (!view || !myDeckFromCollection.current) return
    const myName = session?.seat !== null && session?.seat !== undefined ? view.players[session.seat]?.name : view.players[0]?.name
    const line = view.log[view.log.length - 1]?.msg ?? ''
    const key = `${view.log.length}:${line}`
    if (line.includes('✂') && line.includes(`${myName} rips Erik's Curiosa`) && lastRipHandled.current !== key) {
      lastRipHandled.current = key
      if (ripEriksCuriosa(loadCollection())) {
        setError("✂ That Erik's Curiosa is gone from your collection. Forever.")
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  /** Undo by request (games on this device): show what would be taken back and ask; the computer refuses
   *  a take-back of a move that revealed hidden information (takeBack.ts). */
  function askLocalUndo(mode: 'bot' | 'hotseat') {
    const h = localHistory.current
    if (!localRef.current || h.snaps.length === 0) { setTakeBack({ lines: [], blocked: 'There is nothing to take back yet.', mode }); return }
    setTakeBack(describeTakeBack(h.snaps[h.snaps.length - 1], localRef.current, mode))
  }
  function localUndo() {
    if (!localRef.current || localHistory.current.snaps.length === 0) return
    invalidateBotThink() // a rolled-back position must not be answered by a stale worker reply
    // the recording is cut back with it, the computer's replies to the taken-back move included
    const restored = JSON.parse(popUndo(localHistory.current, recordingRef.current?.actions)!) as GameState
    localRef.current = restored
    setSession((cur) => (cur?.local ? { ...cur, local: restored } : cur))
  }

  // arm/disarm the "↩ Go back" free undo: a card play arms it (its first prompt can
  // be undone free); answering that prompt — or any other action — disarms it.
  function armGoBack(action: Action) {
    if (isCardPlay(action)) {
      // a tentative-ACTIVATE flow keeps "↩ Go back" armed across all its prompts; a plain card play
      // (cast / site) only offers it on the first prompt (disarmed on the first answer).
      tentFlowRef.current = action.t === 'activate' && TENTATIVE_ACTIVATE_ABILITIES.has(action.ability)
      setPlayPending(true)
    } else if (action.t === 'prompt' && tentFlowRef.current) {
      setPlayPending(true) // still mid tentative-activate flow → keep the go-back
    } else {
      tentFlowRef.current = false
      setPlayPending(false)
    }
  }
  // A tentative-activate flow (Persecutor/Animist) keeps the go-back armed across its prompts; once the
  // flow ENDS (committed or rolled back → no prompt left to answer), disarm so a later, unrelated prompt
  // never shows a stale "↩ Go back". (Normal card plays are unaffected — tentFlowRef is false for them.)
  useEffect(() => {
    if (!tentFlowRef.current) return
    const v: any = session?.view ?? session?.local
    if (v && (!v.prompts || v.prompts.length === 0)) { tentFlowRef.current = false; setPlayPending(false) }
  }, [session])

  /** discard a just-played card while its first prompt is open. Local: restore the
   *  pre-cast snapshot. Online: ask the server to roll back the tentative cast (which
   *  the opponent never saw). */
  function freeGoBack() {
    if (session?.kind === 'online') netRef.current?.cancelCast()
    else localUndo()
    tentFlowRef.current = false
    setPlayPending(false)
  }

  /** begin a local pass-and-play (hotseat) session from a ready GameState. Shared by
   *  a fresh game (startHotseat) and a loaded scenario (startScenario). */
  function beginHotseatState(state: GameState, noAchv = false) {
    localHistory.current = emptyUndoHistory()
    recordingRef.current = null // scenarios (which reuse this) don't record; startHotseat sets it after
    reviewFlagsRef.current = []; archiveDifficultyRef.current = null; archivedEndRef.current = false
    postGameRef.current = {}; setGameReview(null); setArchiveNote(null)
    savedReplayIdRef.current = null
    localClockTick.current = Date.now()
    const sess: Session = {
      kind: 'hotseat',
      seat: null,
      local: state,
      view: null,
      noAchv,
      requestUndo: () => askLocalUndo('hotseat'), // both players share the screen: undo is by consent
      onSaveReplay: saveReplay,
      onReportBug: reportBugLocal,
      onFlagForReview: flagForReview,
      send: (action: Action) => {
        // in hotseat the acting player is whoever the UI says is acting
        armGoBack(action)
        const local = localRef.current
        if (!local) return
        runLocal(actingPlayer(local, action), action)
      },
    }
    localRef.current = state
    setSession(sess)
    setPage('game')
    // DEV-only debug bridge: lets a harness inject a board state and drive actions
    // to exercise flows that can't be reached through normal play. Stripped from
    // production builds.
    if (import.meta.env.DEV) {
      const w = window as unknown as Record<string, unknown>
      w.__game = () => localRef.current
      w.__bump = () => bumpSession()
      w.__apply = (actor: PlayerId, action: Action) => {
        const l = localRef.current
        if (l) { applyAction(l, actor, action); bumpSession() }
      }
    }
  }

  function startHotseat(deckA: DeckList, deckB: DeckList, clock: ClockConfig | null = null, secondSeer = false) {
    myDeckFromCollection.current = !!deckA.fromCollection || !!deckB.fromCollection
    const seed = Math.floor(Math.random() * 0xffffffff)
    const first: PlayerId = Math.random() < 0.5 ? 0 : 1
    const decks: [DeckList, DeckList] = [withCollection(deckA), withCollection(deckB)]
    const state = createGame(decks, ['Player 1', 'Player 2'], seed, first, clock, { secondSeer })
    beginHotseatState(state)
    setSession((cur) => (cur ? { ...cur, onRematch: () => startHotseat(deckA, deckB, clock, secondSeer) } : cur))
    recordingRef.current = startReplay('hotseat', decks, ['Player 1', 'Player 2'], seed, first, clock, secondSeer)
  }

  /** load a saved scenario snapshot into a fresh local hotseat game. Deep-cloned so
   *  editing the board never mutates the cached scenario. */
  function startScenario(state: GameState) {
    myDeckFromCollection.current = false
    // scenarios are sandboxes (any board is constructible) → no achievements here
    const copy = JSON.parse(JSON.stringify(state)) as GameState
    migrateLegacyKeywords(copy) // scenarios saved before typed keywords hold them as text
    beginHotseatState(copy, true)
  }

  /** online: the SERVER snapshots its full state (this client only holds a redacted view). Saved
   *  mid-game, it stays unlisted until the game ends — so it can't be loaded to peek at hidden cards. */
  const scenSaveRef = useRef<{ resolve: (note: string) => void; reject: (e: Error) => void } | null>(null)
  function saveScenarioOnline(name: string, isPublic: boolean): Promise<string> {
    if (!auth.isSignedIn()) return Promise.reject(new Error('Sign in to save scenarios.'))
    const net = netRef.current
    if (!net) return Promise.reject(new Error('Not connected.'))
    scenSaveRef.current?.reject(new Error('Superseded.'))
    return new Promise<string>((resolve, reject) => {
      scenSaveRef.current = { resolve, reject }
      net.send({ t: 'saveScenario', name, isPublic, authToken: auth.getToken() })
    })
  }

  /** snapshot the CURRENT local game as a new scenario and save it to the account. */
  async function saveScenarioFromCurrent(name: string, isPublic: boolean): Promise<void> {
    const state = localRef.current
    if (!state) throw new Error('No local game to save.')
    if (!auth.isSignedIn()) throw new Error('Sign in to save scenarios.')
    const clone = JSON.parse(JSON.stringify(state)) as GameState
    await auth.pushScenario({ id: newDeckId(), name, isPublic, data: clone })
  }

  function pushLocalHistory0(snapshot: string, recLen: number) {
    pushUndo(localHistory.current, snapshot, recLen)
  }

  /** Write the current local game to the match archive on this machine (the dev server saves it under
   *  match-replays/ in the repo; see packages/server/src/localReplays.ts). Called automatically when a
   *  recorded game ends and whenever a moment is flagged. Quietly does nothing where the archive is off
   *  (the hosted site), so play is never interrupted. */
  async function archiveLocalGame(): Promise<string> {
    const r = recordingRef.current
    const local = localRef.current
    if (!r || !local) throw new Error('This game is not being recorded.')
    const finished = local.phase === 'over'
    const res = await fetch('/api/local-replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        replay: { ...r, winner: finished ? local.winner : undefined },
        finished,
        turn: local.turn,
        botDifficulty: archiveDifficultyRef.current,
        flags: reviewFlagsRef.current.filter((f) => f.at <= r.actions.length),
        report: postGameRef.current.report,
        review: postGameRef.current.review,
        // a Claude game also carries everything Claude was shown and chose
        claude: archiveDifficultyRef.current === 'claude' ? { usage: claudeUsage(), decisions: claudeJournal() } : undefined,
      }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body?.error ?? 'Could not save the game.')
    return String(body.file ?? '')
  }
  function archiveIfOver(local: GameState) {
    if (local.phase !== 'over' || archivedEndRef.current || !recordingRef.current) return
    archivedEndRef.current = true
    // archive off or unreachable: nothing to do. An archive that is ON but failing is worth saying:
    // otherwise games silently go missing (a token without write access did exactly that).
    void archiveLocalGame().catch((e) => { const m = String((e as Error)?.message ?? ''); if (/^The game was not saved/.test(m)) setArchiveNote(m) })
    void afterGame(local)
    // Meta Lab testing log: a constructed game against the computer (not sealed practice) is a test game
    const rec = recordingRef.current
    if (rec.mode === 'bot' && !sealedReturnRef.current) {
      void autoLogBotGame(rec.decks[0], rec.decks[1], (local.winner ?? null) as 0 | 1 | null, rec.firstPlayer as 0 | 1, archiveDifficultyRef.current ?? undefined).catch(() => { /* best-effort */ })
    }
  }
  /** A finished game against the computer: build the engine report from the replay, ask Claude for a
   *  written review where that is available, and save the game again with both. The game was already
   *  saved once, so nothing is lost if the page is closed while this runs. */
  async function afterGame(local: GameState) {
    const r = recordingRef.current
    if (!r || r.mode !== 'bot') return
    const still = () => recordingRef.current === r // a new game was started: drop the result
    const save = () => archiveLocalGame().catch(() => { /* archive off or unreachable */ })
    try {
      await new Promise((res) => setTimeout(res, 400)) // let the end of the game paint first
      const report = await buildReport(r, 1)
      if (!still()) return
      postGameRef.current.report = report
      await save()
      const status = await claudeStatus().catch(() => null)
      if (!still() || !status?.enabled) return
      setGameReview({ text: '', pending: true })
      const plans = archiveDifficultyRef.current === 'claude' ? claudeJournal().filter((d) => d.plan).map((d) => ({ turn: d.turn, plan: String(d.plan) })) : undefined
      const text = await askGameReview(reportText(r, report, local.log.map((l) => l.msg), { difficulty: archiveDifficultyRef.current, plans }))
      if (!still()) return
      postGameRef.current.review = text
      setGameReview({ text, pending: false })
      await save()
    } catch (e) {
      // the review is a bonus, never in the way of the game — but say why it is missing, and keep the
      // reason with the saved game so a failure can be traced later
      const why = String((e as Error)?.message ?? e).slice(0, 300)
      if (still()) {
        setGameReview({ text: `Claude's review could not be written: ${why}`, pending: false })
        postGameRef.current.review = `(no review: ${why})`
        await save().catch(() => {})
      }
    }
  }
  /** flag the current moment of a local game for review, with a note, and save the game now */
  async function flagForReview(note: string): Promise<string> {
    const r = recordingRef.current
    const local = localRef.current
    if (!r || !local) throw new Error('This game is not being recorded.')
    const flag = { at: r.actions.length, turn: local.turn, note: note.trim() }
    reviewFlagsRef.current.push(flag)
    try { return await archiveLocalGame() } catch (e) {
      reviewFlagsRef.current = reviewFlagsRef.current.filter((f) => f !== flag)
      throw e
    }
  }

  /** save a replay of the current local game to your account (public or private). */
  async function saveReplay(name: string, isPublic: boolean): Promise<void> {
    const r = recordingRef.current
    if (!r) throw new Error('No replay available for this game.')
    if (!auth.isSignedIn()) throw new Error('Sign in (on the home screen) to save replays.')
    r.winner = localRef.current?.winner ?? null
    const id = savedReplayIdRef.current ?? (savedReplayIdRef.current = newDeckId())
    await auth.pushReplay({ id, name, isPublic, data: r })
  }

  /** report a bug in a LOCAL game (hotseat / vs-bot / scenario): send the message + the replay-so-far
   *  + a full scenario snapshot of the current board. The ReplayRecord's own `mode` tags it. */
  async function reportBugLocal(msg: string): Promise<void> {
    const state = localRef.current
    const replay = recordingRef.current
    await auth.reportBug({
      message: msg,
      mode: replay?.mode ?? 'scenario', // scenarios don't record → no replay → tag as 'scenario'
      replay: replay ?? null,
      scenario: state ? (JSON.parse(JSON.stringify(state)) as GameState) : null,
    })
  }

  /** save the just-finished ONLINE game (the server handed us the full record at game-over). */
  async function saveOnlineReplay(name: string, isPublic: boolean): Promise<void> {
    const r = onlineReplayRef.current
    if (!r) throw new Error('No replay available for this game.')
    if (!auth.isSignedIn()) throw new Error('Sign in (on the home screen) to save replays.')
    const id = onlineReplayIdRef.current ?? (onlineReplayIdRef.current = newDeckId())
    await auth.pushReplay({ id, name, isPublic, data: r })
  }

  // ---- tutorial: a lesson is a vs-computer session whose opponent is the scripted coach ----
  const coachRef = useRef<CoachState | null>(null)

  /** after any change to the lesson's game: move past completed steps, record a finished lesson */
  function coachSettle() {
    const c = coachRef.current
    if (!c) return
    c.i = advance(c.lesson, c.i, c.t)
    if (c.i >= c.lesson.steps.length) (c.lesson.puzzle ? markPuzzleSolved : markLessonDone)(c.lesson.id)
  }

  function startLesson(lessonId: string) {
    const lesson = lessonById(lessonId) ?? puzzleById(lessonId)
    if (!lesson) return
    myDeckFromCollection.current = false
    localHistory.current = emptyUndoHistory()
    savedReplayIdRef.current = null
    recordingRef.current = null // lessons aren't recorded or archived
    reviewFlagsRef.current = []; archiveDifficultyRef.current = null; archivedEndRef.current = true
    disposeBotWorker()
    botBannedRef.current.clear()
    const t = lesson.build()
    lesson.steps[0]?.enter?.(t)
    coachRef.current = { lesson, i: 0, t, nope: null }
    coachSettle()
    localClockTick.current = Date.now()
    const sess: Session = {
      kind: 'bot',
      seat: 0,
      local: t.g,
      view: null,
      tutorial: true,
      noAchv: true, // prepared boards → no achievements
      botDifficulty: 'fast',
      onReportBug: reportBugLocal,
      send: (action: Action) => {
        const c = coachRef.current
        if (!c) return
        const why = gate(c.lesson, c.i, action, c.t)
        if (why) { c.nope = why; bumpSession(); return }
        c.nope = null
        if (runLocal(0, action)) { coachSettle(); bumpSession() }
      },
    }
    localRef.current = t.g
    setPlayPending(false)
    setSession(sess)
    setPage('game')
  }

  function coachContinue() {
    const c = coachRef.current
    if (!c) return
    c.i = tutNext(c.lesson, c.i, c.t)
    c.nope = null
    coachSettle()
    bumpSession()
  }

  // ── Sealed practice against the computer ─────────────────────────────────────
  // You open boosters and build; the computer opens its own boosters and builds with
  // buildSealedDeck (shared/cards/sealedBuilder.ts). Everything comes from two seeds, kept in
  // localStorage so the same pool can be built again.
  // The deck you are building is saved with them on every change, so it survives a reload, and after a
  // match you come back to the same deck to edit it and play again (sealedReturnRef).
  const sealedReturnRef = useRef(false)
  const saveSoloSealed = (rec: { cfg: SoloSealedCfg; seed: number; botSeed: number; deck?: DeckList | null }) => {
    try { localStorage.setItem(SOLO_SEALED_KEY, JSON.stringify(rec)) } catch { /* private mode */ }
  }
  function startSealedSolo(cfg: SoloSealedCfg, again?: { seed: number; botSeed: number; deck?: DeckList | null }) {
    const seed = again?.seed ?? Math.floor(Math.random() * 0xffffffff)
    const botSeed = again?.botSeed ?? Math.floor(Math.random() * 0xffffffff)
    const edition = cfg.edition as PackEditionChoice
    const packs = generateSealedPacks(edition, cfg.numPacks, seed)
    const bot = buildSealedDeck(aggregatePool(generateSealedPacks(edition, cfg.numPacks, botSeed)), "Computer's sealed deck")
    const deck = again?.deck ?? null
    saveSoloSealed({ cfg, seed, botSeed, deck })
    setSoloSealed({ cfg, seed, botSeed, packs, pool: aggregatePool(packs), botDeck: bot.deck, deck })
    setPage('sealed-solo')
  }
  /** every change to the deck on the sealed build screen: keep it */
  function keepSealedDeck(deck: DeckList) {
    setSoloSealed((s) => {
      if (!s) return s
      saveSoloSealed({ cfg: s.cfg, seed: s.seed, botSeed: s.botSeed, deck })
      return { ...s, deck }
    })
  }
  function playSealedSolo(deck: DeckList) {
    const s = soloSealed
    if (!s) return
    if (validateSealedDeck(deck, s.pool).some((p) => p.level === 'error')) return
    // the cards left in the pool are the deck's collection (Toolbox and the like fetch from it)
    const mine = autofillSealedDeck({ ...deck, name: 'Your sealed deck' }, s.pool)
    keepSealedDeck(deck)
    startVsBot(mine, s.botDeck, s.cfg.clock, s.cfg.stepBot, s.cfg.difficulty, s.cfg.secondSeer)
    sealedReturnRef.current = true // leaving this game goes back to the deck, not the home page
    setSession((cur) => (cur ? { ...cur, leaveLabel: '✎ Edit deck and play again', matchup: undefined, onRematch: () => playSealedSolo(deck) } : cur)) // sealed practice isn't constructed testing
  }

  function startVsBot(myDeck: DeckList, botDeck: DeckList, clock: ClockConfig | null = null, stepBot = false, difficulty: 'fast' | 'thinking' | 'claude' = 'fast', secondSeer = false) {
    myDeckFromCollection.current = !!myDeck.fromCollection
    sealedReturnRef.current = false
    localHistory.current = emptyUndoHistory()
    savedReplayIdRef.current = null
    disposeBotWorker() // fresh worker (and plan cache) for the new game
    const seed = Math.floor(Math.random() * 0xffffffff)
    const first: PlayerId = Math.random() < 0.5 ? 0 : 1
    const decks: [DeckList, DeckList] = [withCollection(myDeck), withCollection(botDeck)]
    const state = createGame(decks, ['You', 'Computer'], seed, first, clock, { secondSeer })
    localClockTick.current = Date.now()
    const sess: Session = {
      kind: 'bot',
      seat: 0,
      local: state,
      view: null,
      stepBot,
      botDifficulty: difficulty,
      matchup: { decks: [myDeck, botDeck], startedAt: Date.now() },
      onRematch: () => startVsBot(myDeck, botDeck, clock, stepBot, difficulty, secondSeer),
      requestUndo: () => askLocalUndo('bot'), // asked first; the computer refuses only a take-back that would hide what was revealed
      onSaveReplay: saveReplay,
      onReportBug: reportBugLocal,
      onFlagForReview: flagForReview,
      send: (action: Action) => {
        armGoBack(action)
        runLocal(0, action)
      },
    }
    localRef.current = state
    setSession(sess)
    setPage('game')
    recordingRef.current = startReplay('bot', decks, ['You', 'Computer'], seed, first, clock, secondSeer)
    reviewFlagsRef.current = []; archiveDifficultyRef.current = difficulty; archivedEndRef.current = false
    postGameRef.current = {}; setGameReview(null); setArchiveNote(null)
    coachRef.current = null
    resetClaudeBot(); setClaudeNote(null)
  }

  // apply exactly ONE bot action (seat 1). Shared by the auto-timer and the
  // manual "Next bot action" button used in step mode. Mutates the live state
  // OUTSIDE any setState updater (the engine mutates in place; doing it in an
  // updater double-applies under StrictMode), then bumps for a re-render.
  function runBotStep() {
    const local = localRef.current
    if (!local || !botNeedsToAct(local, 1)) return
    if (botStagingRef.current) return // a lifted card is about to be played
    // a lesson: the coach makes its scripted move (or, in the free game, the fast bot's)
    const coach = session?.tutorial ? coachRef.current : null
    if (coach) {
      if (!coachToAct(coach.lesson, coach.i, local)) return
      runFoe(coach.lesson, coach.i, coach.t)
      coachSettle()
      bumpSession()
      return
    }
    if (chargeLocalClock()) { bumpSession(); return } // bot flagged while thinking
    // "Thinking" difficulty: hand the position to the search worker and wait for its reply. Only the
    // first action of the turn actually thinks; the rest are instant plan-replays (hence the delayed
    // spinner). The worker's clock keeps charging seat 1 via the heartbeat while it plans.
    // "Claude" difficulty: queued moves of Claude's plan for this turn play at once; otherwise the search
    // worker is asked for its move first (a few seconds) — it is the hint Claude sees and the fallback —
    // and its answer is routed to finishClaudeMove. The opening hand and draw-pile choices stay with
    // the search bot outright.
    if (session?.botDifficulty === 'claude' && !claudeDefers(local)) {
      if (botBusyRef.current) return
      const quick = claudeQuick(local, 1)
      if (quick) { playBotAction(local, quick); return }
      // economy: Claude has planned this turn already — the search bot finishes it (below)
      if (!claudeSpent(local, 1)) {
        botBusyRef.current = true
        const id = ++botReqIdRef.current
        claudeWaitRef.current = id
        if (botThinkTimerRef.current !== null) clearTimeout(botThinkTimerRef.current)
        botThinkTimerRef.current = window.setTimeout(() => setBotThinking(true), 350)
        askBotWorker({ id, state: JSON.stringify(local), seat: 1, timeBudgetMs: 4000, banned: [...botBannedRef.current], analyze: true })
        return
      }
    }
    if (session?.botDifficulty === 'thinking' || session?.botDifficulty === 'claude') {
      if (botBusyRef.current) return // already waiting on the worker
      botBusyRef.current = true
      const id = ++botReqIdRef.current
      if (botThinkTimerRef.current !== null) clearTimeout(botThinkTimerRef.current)
      botThinkTimerRef.current = window.setTimeout(() => setBotThinking(true), 350)
      askBotWorker({ id, state: JSON.stringify(local), seat: 1, timeBudgetMs: 30000, banned: [...botBannedRef.current] })
      return
    }
    // "Fast" difficulty: the instant procedural bot, computed inline. Score-neutral actions taken
    // earlier this turn are excluded from its search (the anti-loop ward).
    let action: Action
    try {
      action = botAction(local, 1, botBannedRef.current)
    } catch {
      action = { t: 'endTurn' }
    }
    playBotAction(local, action)
  }

  // the bot (seat 1) acts whenever the game waits on it, with a small delay —
  // UNLESS step mode is on, where it waits for the manual "Next bot action" click.
  useEffect(() => {
    if (session?.kind !== 'bot' || !session.local) return
    if (!botNeedsToAct(session.local, 1)) return
    if (session.stepBot) return // manual advance only
    // in a lesson the coach holds still while you read a note
    if (session.tutorial && coachRef.current && !coachToAct(coachRef.current.lesson, coachRef.current.i, session.local)) return
    let cancelled = false
    // ⚙ Computer's pace: the gap between its actions
    const pace = getSetting('tablePace')
    const gap = pace === 'quick' ? 450 : pace === 'relaxed' ? 1500 : 900
    const id = setTimeout(() => { if (!cancelled) runBotStep() }, gap)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  // terminate the search worker when the app unmounts (frees the background thread).
  useEffect(() => () => { botWorkerRef.current?.terminate(); botWorkerRef.current = null }, [])

  // chess-clock heartbeat: charge the running seat in local modes (server does it
  // online) and drive a 4Hz re-render so the clocks visibly count down.
  useEffect(() => {
    if (!session) return
    const hasClock = session.kind === 'online' ? !!session.view?.clock : !!localRef.current?.clock
    if (!hasClock) return
    const id = setInterval(() => {
      if (session.kind !== 'online') {
        if (chargeLocalClock()) { bumpSession(); return }
      }
      setClockNow(Date.now())
    }, 250)
    return () => clearInterval(id)
  }, [session])

  // one message handler for BOTH a fresh connection and an auto-reconnect/rejoin.
  function onNetMessage(net: Net, msg: ServerMsg): void {
    if (msg.t === 'error') {
      setError(msg.msg); setSearching(false)
      // the room is gone (server restarted / room expired) — drop the stale creds + URL
      if (/room not found|invalid token/i.test(msg.msg)) {
        leavingRef.current = true
        clearRoom(); clearRoomUrl()
        net.close(); if (netRef.current === net) netRef.current = null
        setSession(null); setPage('home')
      }
      return
    }
    if (msg.t === 'searching') { setSearching(true); return }
    if (msg.t === 'roomClosed') {
      // the room was deleted (a player closed it, or the server did). Close THIS socket, and if it was
      // the active room session, drop it and go home. A stale socket (we already moved to a new game via
      // a match pairing) is just closed quietly without disturbing the current session.
      net.close()
      if (netRef.current === net) {
        leavingRef.current = true
        clearRoom(); clearRoomUrl(); netRef.current = null
        setSession(null); setSealed(null); setPage('home')
        setError(msg.msg || 'The room was closed.')
      }
      return
    }
    if (msg.t === 'undoAsk') setUndoAsk(msg.from)
    if (msg.t === 'editorAsk') setEditorAsk(msg.from)
    if (msg.t === 'scenarioSaved') {
      const p = scenSaveRef.current; scenSaveRef.current = null
      if (p) { if (msg.ok) p.resolve(msg.hidden ? 'Saved ✓ — it appears in Scenarios once this game ends.' : 'Saved ✓'); else p.reject(new Error(msg.error ?? 'Save failed.')) }
    }
    if (msg.t === 'editorGranted') setSession((cur) => (cur ? { ...cur, editorAllowed: true } : cur))
    // system notices (undo/editor/rematch/room) stay as a dismissable toast; a real player's or
    // spectator's canned phrase shows as a board bubble for a few seconds.
    if (msg.t === 'chat') { if (msg.from === 'system') setError(msg.msg); else pushChat(msg.from ?? '', msg.msg) }
    if (msg.t === 'joined') {
      setSearching(false)
      setRoomUrl(msg.id) // the URL uses the opaque UUID; the short code is for typing/sharing
      // a seated player remembers its rejoin token + how to reconnect; a spectator
      // just re-spectates on reconnect (no token to store). Reconnect by UUID.
      if (msg.token != null && msg.seat !== null) {
        const id = msg.id, token = msg.token
        saveRoom({ id, code: msg.code, token, seat: msg.seat })
        net.onReopen = () => net.rejoin(id, token, auth.getToken())
      } else {
        const id = msg.id
        net.onReopen = () => net.spectate(id)
      }
      setSession((cur) => ({
        kind: 'online',
        seat: msg.seat,
        view: cur?.view ?? null,
        roomCode: msg.code,
        mode: msg.mode ?? 'standard',
        send: (action: Action) => { armGoBack(action); net.action(action) },
        onReportBug: (m: string) => net.reportBug(m), // server captures the replay-so-far + scenario
        requestUndo: () => net.send({ t: 'undoRequest' }),
        requestEditor: () => net.send({ t: 'editorRequest' }),
        sendChat: (msg: string) => net.chat(msg),
        updateRoom: (deck: DeckList, clock: ClockConfig | null) => net.roomConfig(withCollection(deck), clock),
        sealedSubmit: (deck: DeckList, ready: boolean) => net.sealedDeck(deck, ready),
        rematchVote: (yes: boolean) => net.rematchVote(yes),
        rematchDeck: (deck: DeckList) => net.rematchDeck(withCollection(deck)),
        editorAllowed: cur?.editorAllowed ?? false,
        rematchDeadline: cur?.rematchDeadline ?? null,
        rematchLobby: cur?.rematchLobby ?? false,
      }))
      setPage('game')
    }
    if (msg.t === 'rematchStart') {
      // both players agreed → the room is back at DECK SELECTION. Drop the finished board (view=null,
      // which routes to the waiting screen) and flag the rematch lobby so it shows a deck picker for
      // BOTH seats. Sealed rooms re-enter their own deckbuild via the sealedState message instead.
      setUndoAsk(null); setEditorAsk(null)
      if (msg.mode !== 'sealed') {
        setSession((cur) => (cur ? { ...cur, view: null, rematchLobby: true, rematchDeadline: null, rematchYou: false, rematchOpp: false } : cur))
      }
    }
    if (msg.t === 'sealedState') {
      // "players keep all the cards they open" — credit your pool to your collection
      // once per room (guarded so a reconnect doesn't double it).
      if (!msg.spectator) keepSealedPool(loadRoom()?.id ?? '', msg.pool, msg.numPacks)
      setSealed(msg)
      setPage('game')
    }
    if (msg.t === 'state') {
      viewAtRef.current = Date.now() // anchor for smooth clock extrapolation
      setSealed(null) // deckbuild is over — the game has begun
      // pending undo/editor asks ride in synced state (not one-shot), so they show
      // even after a tab switch / disconnect / reconnect and clear once resolved.
      if (msg.undoAsk !== undefined) setUndoAsk(msg.undoAsk)
      if (msg.editorAsk !== undefined) setEditorAsk(msg.editorAsk)
      // online replay: the server hands seated players the finished record at game-over (null while
      // live). Hold it + reset the save id when a NEW game's record arrives, so re-saves dedupe but a
      // fresh game gets its own entry. Rides in every state → survives a reconnect to the over screen.
      if (msg.replay !== undefined) {
        const prev = onlineReplayRef.current
        onlineReplayRef.current = msg.replay ?? null
        if (!msg.replay || prev?.createdAt !== msg.replay.createdAt) onlineReplayIdRef.current = null
      }
      setSession((cur) =>
        cur
          ? {
              ...cur,
              view: msg.view,
              editorAllowed: msg.editorAllowed ?? cur.editorAllowed,
              // the game-over "💾 Save replay" form keys off onSaveReplay — expose it only once the
              // server has delivered the finished record (seated players only).
              onSaveReplay: onlineReplayRef.current ? saveOnlineReplay : undefined,
              // rematch offer rides in synced state (survives reconnect); a fresh non-over game
              // clears the lobby flag so the board shows instead of the deck picker.
              rematchDeadline: msg.rematchDeadline !== undefined ? msg.rematchDeadline : cur.rematchDeadline,
              rematchYou: msg.rematchYou ?? false,
              rematchOpp: msg.rematchOpp ?? false,
              rematchLobby: (msg.view as PlayerView | null) ? false : cur.rematchLobby,
            }
          : cur,
      )
    }
  }

  /** attach the shared message handler + a reconnect toast to a Net. */
  function wireNet(net: Net): void {
    net.onMessage = (msg: ServerMsg) => onNetMessage(net, msg)
    net.onClose = () => { if (!leavingRef.current && net.onReopen) setError('⚠ Connection lost — reconnecting…') }
  }

  function startOnline(mode: 'create' | 'join' | 'spectate' | 'matchmake' | 'rejoin', name: string, deck: DeckList | null, code?: string, clock?: ClockConfig | null, isPublic?: boolean, secondSeer?: boolean, precon?: boolean) {
    // matchmaking lives on its OWN socket so it can run alongside a room you created (create + queue).
    if (mode === 'matchmake') return startMatchmake(name, deck!)
    myDeckFromCollection.current = !!deck?.fromCollection
    recordingRef.current = null // online games are recorded server-side, not here
    onlineReplayRef.current = null
    onlineReplayIdRef.current = null
    leavingRef.current = false
    const net = new Net()
    netRef.current = net
    wireNet(net)
    net.onOpen = () => {
      const authToken = auth.getToken() // when signed in, the server uses the account username
      if (mode === 'create') net.create(name, withCollection(deck!), clock ?? null, !!isPublic, authToken, !!secondSeer, !!precon)
      else if (mode === 'spectate') net.spectate(code!, name, authToken)
      // rejoin one of YOUR games (from anywhere): use the stored per-room token if this
      // browser has it, otherwise fall back to account-based rejoin (server matches by
      // account). `code` is the room id.
      else if (mode === 'rejoin') { const st = loadRoom(); net.rejoin(code!, st && st.id === code ? st.token : '', authToken) }
      else net.join(code!, name, withCollection(deck!), authToken)
    }
    net.connect()
  }

  /** Queue for a random battle on a dedicated socket (matchRef), leaving any room session (netRef)
   *  untouched. On a pairing the socket is promoted to the room session via the shared 'joined' path. */
  function startMatchmake(name: string, deck: DeckList) {
    matchRef.current?.close() // only one search at a time
    const net = new Net()
    matchRef.current = net
    net.onMessage = (msg: ServerMsg) => onMatchMessage(net, msg)
    net.onClose = () => {} // a dropped search socket just ends the search; no reconnect
    net.onOpen = () => net.matchmake(name, withCollection(deck), auth.getToken())
    net.connect()
    setSearching(true)
  }

  /** messages on the matchmaking socket: stay quiet until paired, then promote to the full session. */
  function onMatchMessage(net: Net, msg: ServerMsg) {
    if (msg.t === 'searching') { setSearching(true); return }
    if (msg.t === 'matchCancelled') {
      setSearching(false)
      if (matchRef.current === net) { net.close(); matchRef.current = null }
      return
    }
    if (msg.t === 'error') {
      setError(msg.msg); setSearching(false)
      if (matchRef.current === net) { net.close(); matchRef.current = null }
      return
    }
    if (msg.t === 'joined') {
      // paired! this socket becomes the game session. Tear down any room session we were also holding
      // (the server already closed that room) and hand the match socket to the normal online pipeline.
      setSearching(false)
      matchRef.current = null
      if (netRef.current && netRef.current !== net) { leavingRef.current = true; netRef.current.close() }
      netRef.current = net
      wireNet(net) // swap in the full session wiring for all SUBSEQUENT messages…
      onNetMessage(net, msg) // …and run the normal 'joined' handling for THIS one
      return
    }
    // anything else before promotion is ignored
  }

  function cancelMatchmaking() {
    matchRef.current?.cancelMatch()
    matchRef.current?.close()
    matchRef.current = null
    setSearching(false)
  }

  /** create or join a SEALED room (no deck up front — packs open in the deckbuild phase). */
  function startSealed(mode: 'create' | 'join', name: string, opts: { cfg?: SealedConfig; code?: string; clock?: ClockConfig | null; isPublic?: boolean; secondSeer?: boolean }) {
    myDeckFromCollection.current = false
    leavingRef.current = false
    const net = new Net()
    netRef.current = net
    wireNet(net)
    net.onOpen = () => {
      const authToken = auth.getToken()
      if (mode === 'create') net.createSealed(name, opts.cfg!, opts.clock ?? null, !!opts.isPublic, authToken, !!opts.secondSeer)
      else net.joinSealed(opts.code!, name, authToken)
    }
    net.connect()
  }

  // If a waiting player wandered off to browse (created a room / matchmaking), pull them back
  // into the game the instant it actually starts — i.e. the online view goes absent → present.
  const hadOnlineViewRef = useRef(false)
  useEffect(() => {
    const hasView = session?.kind === 'online' && !!session.view
    if (hasView && !hadOnlineViewRef.current && page !== 'game') setPage('game')
    hadOnlineViewRef.current = hasView
  }, [session, page])

  // on load: reconnect a seated player from their stored token + /room URL, or send a
  // fresh visitor of a shared /room/<CODE> link to Home with the code prefilled.
  useEffect(() => {
    if (session) return
    const urlId = roomCodeFromUrl()
    const stored = loadRoom()
    // a stored token (matching the URL room, if any) → seated reconnect (by UUID)
    if (stored && (!urlId || urlId === stored.id)) {
      leavingRef.current = false
      const net = new Net()
      netRef.current = net
      wireNet(net)
      net.onOpen = () => net.rejoin(stored.id, stored.token, auth.getToken())
      net.onReopen = () => net.rejoin(stored.id, stored.token, auth.getToken())
      net.connect()
      setRoomUrl(stored.id)
      return
    }
    // shared link opened without a seat token → offer join/spectate on Home
    if (urlId) { setPendingJoin(urlId); clearRoom() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const hotseatView = useMemo(() => {
    if ((session?.kind !== 'hotseat' && session?.kind !== 'bot') || !session.local) return null
    if (import.meta.env.DEV) (window as any).__sorc = session.local
    // in bot mode the human is always seat 0; in hotseat the viewpoint follows the action
    return viewFor(session.local, session.kind === 'bot' ? botDisplaySeat(session.local) : hotseatViewpoint(session.local))
  }, [session])

  // Harvest any achievements the current state records for the seats THIS browser controls
  // (hotseat = both, vs-bot = seat 0, online = your seat), persist them, and toast the new ones.
  // markUnlocked de-dupes against what's already earned, so re-running on every state update is safe.
  useEffect(() => {
    if (!session || session.noAchv) return // scenarios earn nothing
    const seats: PlayerId[] =
      session.kind === 'hotseat' ? [0, 1]
        : session.kind === 'bot' ? [0]
          : session.seat !== null ? [session.seat] : []
    if (!seats.length) return
    const flow: any = session.kind === 'online' ? session.view?.flow : session.local?.flow
    const list = flow?.achievements as { id: string; seat: PlayerId }[] | undefined
    if (!list?.length) return
    const fresh = markUnlocked(list.filter((u) => seats.includes(u.seat)).map((u) => u.id))
    if (fresh.length) setAchvToasts((cur) => [...cur, ...fresh.map((id) => ({ key: achvToastKey.current++, id }))])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  // Mobile GUI mode: auto-on for real phones (a "redirect" that also marks the URL
  // with ?mobile so it's shareable), forcible on desktop via /mobile or ?mobile for a
  // phone-frame preview. See src/mobile.ts.
  const mm = useMobileMode()
  useEffect(() => {
    if (mm.mobile && !mm.simulated) {
      try {
        const u = new URL(location.href)
        if (!u.searchParams.has('mobile') && !/^\/mobile(\/|$)/.test(u.pathname)) {
          u.searchParams.set('mobile', '1')
          history.replaceState(null, '', u.pathname + u.search)
        }
      } catch { /* ignore */ }
    }
  }, [mm.mobile, mm.simulated])

  // Real mobile: the browser's chrome (URL/nav bar) both SHRINKS the visible area and
  // OFFSETS it (a top bar pushes the visible region down). `100dvh`/`top:0` ignore both,
  // so content clips behind the bar. `visualViewport` gives the true visible RECT — publish
  // its offset + size as CSS vars and pin the game container exactly to it. Recomputed on
  // resize, orientation change, and toolbar show/hide (visualViewport resize/scroll).
  useEffect(() => {
    if (!mm.mobile || mm.simulated) return
    const vv = window.visualViewport
    const set = () => {
      const s = document.documentElement.style
      s.setProperty('--vv-top', `${Math.round(vv?.offsetTop ?? 0)}px`)
      s.setProperty('--vv-left', `${Math.round(vv?.offsetLeft ?? 0)}px`)
      s.setProperty('--vv-width', `${Math.round(vv?.width ?? window.innerWidth)}px`)
      s.setProperty('--vv-height', `${Math.round(vv?.height ?? window.innerHeight)}px`)
    }
    set()
    vv?.addEventListener('resize', set)
    vv?.addEventListener('scroll', set)
    window.addEventListener('resize', set)
    window.addEventListener('orientationchange', set)
    return () => {
      vv?.removeEventListener('resize', set)
      vv?.removeEventListener('scroll', set)
      window.removeEventListener('resize', set)
      window.removeEventListener('orientationchange', set)
      const s = document.documentElement.style
      s.removeProperty('--vv-top'); s.removeProperty('--vv-left')
      s.removeProperty('--vv-width'); s.removeProperty('--vv-height')
    }
  }, [mm.mobile, mm.simulated])

  // ── Back-button guard ────────────────────────────────────────────────────────────────────────
  // The site is ONE page, so the phone's Back button / edge-swipe used to leave it and drop the game
  // (very easy to do by accident on a phone). While a game screen is open we hold one extra history
  // entry: Back only pops that entry, so you stay on the site, and we ASK before leaving a game that
  // is still in progress. A finished game just goes back to the menu.
  const [confirmLeave, setConfirmLeave] = useState(false)
  const gameOpen = page === 'game' && !!session
  const gameOpenRef = useRef(gameOpen); gameOpenRef.current = gameOpen
  const curView = session?.kind === 'online' ? session.view : hotseatView
  const gameOverRef = useRef(false); gameOverRef.current = curView?.phase === 'over'
  const backTrapRef = useRef(false) // our extra history entry is on top
  const skipPopRef = useRef(0) // popstates caused by our own history.back() below
  const leaveGameRef = useRef<() => void>(() => {})
  const armBackTrap = (href?: string | null) => {
    try {
      history.pushState({ rfBackTrap: 1 }, '', href ?? location.href)
      gameHref = location.pathname + location.search
      backTrapRef.current = true
    } catch { /* history unavailable */ }
  }
  useEffect(() => {
    const onPop = () => {
      if (skipPopRef.current > 0) { skipPopRef.current--; return }
      if (!backTrapRef.current) return
      backTrapRef.current = false
      if (!gameOpenRef.current) return
      if (gameOverRef.current) { leaveGameRef.current(); return }
      armBackTrap(gameHref) // stay on the game (and keep its /room/… address), then ask
      setConfirmLeave(true)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!gameOpen) return
    armBackTrap()
    return () => {
      setConfirmLeave(false)
      // left through an in-game button: drop our extra entry so Back behaves normally again
      if (backTrapRef.current) { backTrapRef.current = false; skipPopRef.current++; try { history.back() } catch { skipPopRef.current-- } }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameOpen])
  // a real phone: also warn before a reload / pull-to-refresh / tab close throws away a game against
  // the computer or a hotseat game (those live only in this tab; an online game can be rejoined).
  const localGameOpen = gameOpen && session?.kind !== 'online' && mm.mobile && !mm.simulated
  useEffect(() => {
    if (!localGameOpen) return
    const warn = (e: BeforeUnloadEvent) => { if (!gameOverRef.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [localGameOpen])
  const leaveGame = () => {
    if (!session) return
    leavingRef.current = true
    netRef.current?.close()
    netRef.current = null
    disposeBotWorker()
    clearRoom(); clearRoomUrl()
    const wasLesson = !!session.tutorial
    const wasPuzzle = !!coachRef.current?.lesson.puzzle
    coachRef.current = null
    if (session.kind === 'online' && !session.view && sealed) setSealed(null) // left during a sealed deckbuild
    setSession(null)
    // a sealed practice game: back to your deck, to edit it and play again
    const toSealed = sealedReturnRef.current && !!soloSealed
    sealedReturnRef.current = false
    setPage(toSealed ? 'sealed-solo' : !wasLesson ? 'home' : wasPuzzle ? 'puzzles' : 'tutorial')
  }
  leaveGameRef.current = leaveGame

  // the mobile frame is PORTRAIT for menus (scrollable) and LANDSCAPE only for the game.
  // The SEALED deckbuild phase runs while page === 'game' but before there's a board (no view yet);
  // it's really a menu, so it must NOT get the fixed landscape 866×400 overflow-hidden game frame
  // (that clipped the whole builder) — treat it as a scrollable portrait menu instead.
  const inSealedBuild = !!(sealed && session?.kind === 'online' && !session?.view)
  const atGame = page === 'game' && !inSealedBuild
  // A touch device on the DESKTOP game layout (e.g. an iPad, which we serve the PC layout) held
  // upright → nudge it to landscape, where the 1600×900 game canvas fills the screen.
  const desktopRotateHint = !mm.mobile && atGame && mm.touch && mm.portrait
  const appClass = `app${mm.mobile ? ' mobile' : ''}${mm.simulated ? ' mobile-sim' : ''}${mm.mobile && atGame ? ' at-game' : ''}${mm.mobile && mm.portrait && !mm.simulated ? ' portrait' : ''}${!mm.mobile && page === 'game' ? ' at-game-desktop' : ''}${desktopRotateHint ? ' rotate-hint' : ''}`

  return (
    <div className={appClass}>
      <div className="site-banners">
        {restartAt && restartAt > restartNow && restartDismissed !== restartAt && (
          <div className="restart-banner" data-restart>
            <span>⚠ Server restarts in {fmtRestart(restartAt - restartNow)} — all ongoing battles will end.</span>
            <button className="restart-x" title="Dismiss" onClick={() => setRestartDismissed(restartAt)}>✕</button>
          </div>
        )}
        {siteMsg && siteMsgDismissed !== siteMsg.until && (
          <div className="restart-banner site-message" data-site-message>
            <span>📢 {siteMsg.text}</span>
            <button className="restart-x" title="Dismiss" onClick={() => setSiteMsgDismissed(siteMsg.until)}>✕</button>
          </div>
        )}
      </div>
      {error && <div className="toast error">{error}</div>}
      {confirmLeave && gameOpen && (
        <div className="leave-guard" data-leave-guard onClick={() => setConfirmLeave(false)}>
          <div className="leave-guard-box" onClick={(e) => e.stopPropagation()}>
            <h3>Leave this game?</h3>
            <p>{session?.kind === 'online' ? 'You pressed Back. Leaving takes you out of this room.' : 'You pressed Back. If you leave, this game is lost.'}</p>
            <div className="leave-guard-btns">
              <button className="leave-guard-stay" onClick={() => setConfirmLeave(false)}>Keep playing</button>
              <button className="danger" onClick={() => { setConfirmLeave(false); leaveGame() }}>Leave game</button>
            </div>
          </div>
        </div>
      )}
      <AchievementToasts toasts={achvToasts} onDismiss={(key) => setAchvToasts((c) => c.filter((t) => t.key !== key))} />
      {/* Non-blocking so you can keep browsing (decks, collection…) while you queue — and it runs on its
          own socket, so it stacks with a room you're also holding (create + queue at once). */}
      {searching && (!session || !session.view) && (
        <div className="waitbanner">
          <span className="spinner">⚔</span>
          <span>Looking for an opponent… <span className="wb-sub">you'll be matched with the next player who queues</span></span>
          <button onClick={cancelMatchmaking}>Cancel</button>
        </div>
      )}
      {/* Created a room and wandered off to browse: a non-blocking banner to jump back or bail. */}
      {session?.kind === 'online' && !session.view && page !== 'game' && (
        <div className="waitbanner">
          <span className="spinner">⏳</span>
          <span>Waiting for an opponent in your room…</span>
          <button onClick={() => setPage('game')}>Return to room</button>
          <button onClick={() => {
            leavingRef.current = true
            netRef.current?.close(); netRef.current = null
            clearRoom(); clearRoomUrl(); setSession(null)
          }}>Leave</button>
          {/* Leave keeps the room open for rejoin; Close deletes it (server replies roomClosed). */}
          <button onClick={() => netRef.current?.closeRoom()} title="Delete this room">Close room</button>
        </div>
      )}
      {takeBack && (
        <div className="modal takeback" style={{ zIndex: 120 }} role="dialog" aria-label="Take back your last move">
          <h3>↩ {takeBack.blocked && takeBack.lines.length === 0 ? 'Nothing to take back' : 'Take back your last move?'}</h3>
          {takeBack.lines.length > 0 && (
            <>
              <p className="tb-what">{takeBack.mode === 'bot' ? 'This would undo:' : 'This would undo (both players should agree):'}</p>
              <ul className="tb-lines">{takeBack.lines.slice(-8).map((l, i) => <li key={i}>{relabelCoords(l)}</li>)}</ul>
            </>
          )}
          {takeBack.blocked ? (
            <>
              {takeBack.lines.length > 0 && <p className="tb-blocked">{relabelCoords(takeBack.blocked)}</p>}
              {takeBack.lines.length === 0 && <p>{takeBack.blocked}</p>}
              <button data-confirm onClick={() => setTakeBack(null)}>OK</button>
            </>
          ) : (
            <>
              <button
                data-confirm
                onClick={() => {
                  const undone = takeBack.lines[0]
                  setTakeBack(null)
                  localUndo()
                  // the take-back goes in the game log, so the game's story stays honest
                  const st = localRef.current
                  if (st && undone) {
                    st.log.push({ turn: st.turn, msg: `↩ Took back: ${undone}` } as any)
                    setSession((cur) => (cur?.local ? { ...cur, local: st } : cur))
                  }
                }}
              >
                {takeBack.mode === 'bot' ? 'Take it back' : 'We agree: take it back'}
              </button>
              <button onClick={() => setTakeBack(null)}>Keep playing</button>
            </>
          )}
        </div>
      )}
      {undoAsk && (
        <div className="modal" style={{ zIndex: 120 }}>
          <h3>↩ {undoAsk} asks to undo the last action</h3>
          <button
            onClick={() => {
              netRef.current?.send({ t: 'undoReply', ok: true })
              setUndoAsk(null)
            }}
          >
            Allow
          </button>
          <button
            onClick={() => {
              netRef.current?.send({ t: 'undoReply', ok: false })
              setUndoAsk(null)
            }}
          >
            Decline
          </button>
        </div>
      )}
      {editorAsk && (
        <div className="modal" style={{ zIndex: 120 }}>
          <h3>✎ {editorAsk} asks to use the Editor</h3>
          <p style={{ opacity: 0.75, maxWidth: 380 }}>
            The Editor lets them directly change the game state (life, mana, cards on the board, and more) to
            resolve card text manually. Allow only if you trust them — every use is logged.
          </p>
          <button
            onClick={() => {
              netRef.current?.send({ t: 'editorReply', ok: true })
              setEditorAsk(null)
            }}
          >
            Allow
          </button>
          <button
            onClick={() => {
              netRef.current?.send({ t: 'editorReply', ok: false })
              setEditorAsk(null)
            }}
          >
            Decline
          </button>
        </div>
      )}
      {page === 'home' && (
        <Home
          key={`home-${decksRev}-${pendingJoin ?? ''}`}
          username={username}
          onAuth={onAuth}
          onHotseat={startHotseat}
          onOnline={startOnline}
          onSealed={startSealed}
          onVsBot={startVsBot}
          onSealedSolo={startSealedSolo}
          onDecks={() => setPage('decks')}
          onCollection={() => setPage('collection')}
          onScenarios={() => setPage('scenarios')}
          onTutorial={() => setPage('tutorial')}
          onPuzzles={() => setPage('puzzles')}
          onWatchReplay={() => setPage('replays')}
          onMetaLab={() => { history.replaceState(null, '', '/meta'); setPage('meta') }}
          isAdmin={auth.isAdminUser()}
          onOpenBugs={() => setPage('bugs')}
          initialRoomCode={pendingJoin}
        />
      )}
      {page === 'meta' && (
        <MetaLabPage decks={loadDecks()} onBack={() => { history.replaceState(null, '', '/'); setPage('home') }} />
      )}
      {page === 'replays' && (
        <ReplaysPage
          username={username}
          onBack={() => setPage('home')}
          onWatch={(r) => { setReplayReturn('replays'); setReplayData(r); setPage('replay') }}
        />
      )}
      {page === 'replay' && replayData && (
        <ReplayViewer
          replay={replayData}
          mobile={mm.mobile}
          onLeave={() => { setReplayData(null); setPage(replayReturn) }}
        />
      )}
      {page === 'bugs' && (
        <BugsAdminPage
          onBack={() => setPage('home')}
          onOpenReplay={(r) => { setReplayReturn('bugs'); setReplayData(r); setPage('replay') }}
          onOpenScenario={(state) => startScenario(state)}
        />
      )}
      {page === 'sealed-solo' && soloSealed && (
        <SealedDeckbuild
          solo
          pool={soloSealed.pool}
          packs={soloSealed.packs}
          edition={soloSealed.cfg.edition}
          numPacks={soloSealed.cfg.numPacks}
          deadline={null}
          oppReady
          oppPresent
          youReady={false}
          initialDeck={soloSealed.deck}
          spectator={false}
          roomKey={`solo-${soloSealed.seed}`}
          onSubmit={(deck, ready) => { if (ready) playSealedSolo(deck); else keepSealedDeck(deck) }}
          onLeave={() => { setSoloSealed(null); setPage('home') }}
        />
      )}
      {page === 'decks' && <DeckBuilder onBack={() => setPage('home')} />}
      {page === 'collection' && <CollectionPage onBack={() => setPage('home')} />}
      {page === 'tutorial' && (
        <TutorialPage onBack={() => setPage('home')} onStart={startLesson} />
      )}
      {page === 'puzzles' && (
        <PuzzlePage onBack={() => setPage('home')} onStart={startLesson} />
      )}
      {page === 'scenarios' && (
        <ScenariosPage
          username={username}
          onBack={() => setPage('home')}
          onLoad={(state) => startScenario(state)}
        />
      )}
      {page === 'game' && session && session.kind === 'online' && !session.view && sealed && (
        <SealedDeckbuild
          pool={sealed.pool}
          packs={sealed.packs}
          edition={sealed.edition}
          numPacks={sealed.numPacks}
          deadline={sealed.deadline}
          oppReady={sealed.oppReady}
          oppPresent={sealed.oppPresent}
          youReady={sealed.youReady}
          initialDeck={sealed.deck}
          spectator={sealed.spectator}
          roomKey={loadRoom()?.id ?? session.roomCode ?? ''}
          onSubmit={(deck, ready) => session.sealedSubmit?.(deck, ready)}
          onLeave={() => {
            leavingRef.current = true
            netRef.current?.close()
            netRef.current = null
            clearRoom(); clearRoomUrl()
            setSealed(null); setSession(null); setPage('home')
          }}
        />
      )}
      {page === 'game' && session && !(session.kind === 'online' && !session.view && sealed) && (
        <>
          <Game
            session={session}
            view={session.kind === 'online' ? session.view : hotseatView}
            hotseatViewpoint={session.kind === 'bot' && session.local ? botDisplaySeat(session.local) : session.kind === 'hotseat' && session.local ? hotseatViewpoint(session.local) : null}
            clockNow={clockNow}
            clockAnchorAt={viewAtRef.current}
            onSaveScenario={session.kind !== 'online' ? saveScenarioFromCurrent : saveScenarioOnline}
            onGoBack={playPending ? freeGoBack : undefined}
            mobile={mm.mobile}
            botControl={session.kind === 'bot' && !session.tutorial && localRef.current ? {
              stepMode: !!session.stepBot,
              canAdvance: botNeedsToAct(localRef.current, 1),
              onAuto: () => setSession((cur) => (cur ? { ...cur, stepBot: false } : cur)),
              onStep: () => setSession((cur) => (cur ? { ...cur, stepBot: true } : cur)),
              onNext: runBotStep,
              trail: botTrail,
              lift: botLift,
              botSeat: 1,
            } : undefined}
            onLeave={leaveGame}
            // keep the online session alive and just switch pages, so a player waiting for an
            // opponent (created room / matchmaking) can browse the rest of the site meanwhile.
            onBrowse={session.kind === 'online' && !session.view ? () => setPage('home') : undefined}
          />
          {chatMsgs.length > 0 && (
            <div className="chat-overlay">
              {chatMsgs.map((c) => (
                <div key={c.id} className="chat-bubble">
                  {c.from && <span className="chat-from">{c.from}</span>}
                  <span className="chat-text">{c.text}</span>
                </div>
              ))}
            </div>
          )}
          {session.tutorial && coachRef.current && (
            <TutorialCoach
              coach={coachRef.current}
              series={coachRef.current.lesson.puzzle ? PUZZLES : LESSONS}
              onContinue={coachContinue}
              onRestart={() => startLesson(coachRef.current!.lesson.id)}
              onExit={() => { const pz = !!coachRef.current?.lesson.puzzle; coachRef.current = null; setSession(null); setPage(pz ? 'puzzles' : 'tutorial') }}
              onNextLesson={(id) => startLesson(id)}
            />
          )}
          {/* stepping through the computer's turn: the paused bar sits at the top centre, clear of the log
              (⏸ Step / ⏩ Auto also live in the log's header) */}
          {!mm.mobile && session.kind === 'bot' && !session.tutorial && localRef.current && session.stepBot && botNeedsToAct(localRef.current, 1) && (
            <div className="botstepbar">
              <span>🤖 Computer's turn — paused</span>
              <button className="botstep-next" title="Next computer action (D)" onClick={runBotStep}>▶ Next action</button>
              <button className="botstep-auto" onClick={() => setSession((cur) => (cur ? { ...cur, stepBot: false } : cur))}>⏩ Resume auto</button>
            </div>
          )}
          {botThinking && (
            <div className="bot-thinking" role="status" aria-live="polite">
              <span className="bot-thinking-spinner" aria-hidden="true" />
              <span>{session.botDifficulty === 'claude' ? 'Claude is thinking…' : 'Computer is thinking…'}</span>
            </div>
          )}
          {botNote && (
            <div className="archive-note" role="alert">
              <button className="game-review-close" onClick={() => setBotNote(null)} aria-label="Close">×</button>
              <b>⚠ Computer opponent</b> {botNote}
            </div>
          )}
          {archiveNote && (
            <div className="archive-note" role="alert">
              <button className="game-review-close" onClick={() => setArchiveNote(null)} aria-label="Close">×</button>
              <b>⚠ Game archive</b> {archiveNote}
            </div>
          )}
          {gameReview && (
            <div className="game-review" role="status" aria-live="polite">
              <button className="game-review-close" onClick={() => setGameReview(null)} aria-label="Close the review">×</button>
              <span className="claude-note-tag">✳ Game review</span>
              {gameReview.pending ? <span className="game-review-wait">Claude is reviewing the game…</span> : <div className="game-review-text">{gameReview.text}</div>}
            </div>
          )}
          {session.botDifficulty === 'claude' && claudeNote && (
            <div className={`claude-note ${claudeNote.fallback ? 'is-fallback' : ''}`} role="status" aria-live="polite" title="Claude's plan for its turn">
              <span className="claude-note-tag">✳ Claude</span>{claudeNote.text}
              <button className="claude-note-save" onClick={downloadClaudeLog} title="Save everything Claude was shown and chose this game, with the game log, as a file — for reviewing its play">⬇ Save game for review</button>
              {(() => { const u = claudeUsage(); const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)); return u.calls ? <span className="claude-note-usage">{u.calls} calls · {k(u.input + u.cacheRead + u.cacheWrite)} tokens in{u.cacheRead ? ` (${k(u.cacheRead)} cached)` : ''} · {k(u.output)} out</span> : null })()}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** whose BOARD the hotseat device shows right now (pass-and-play). During a Thaïs
 *  turn this is the CONTROLLED seat — the device flips to the hand being played, and
 *  the same person pilots it (act-permission maps to the controller via actingSeatFor). */
export function hotseatViewpoint(state: GameState): PlayerId {
  if (state.prompts.length > 0) return state.prompts[0].player
  if (state.phase === 'mulligan') {
    if (!state.players[0].keptHand) return 0
    return 1
  }
  return state.activePlayer
}

/** whose BOARD the vs-Computer human (seat 0) sees. Normally their own seat; but when
 *  Thaïs hands the human control of the computer's turn, the board flips to seat 1 so
 *  they can see (and play) that hand. (When the computer controls the human's turn it
 *  just plays it and the human watches from seat 0.) */
export function botDisplaySeat(state: GameState): PlayerId {
  if (state.phase === 'mulligan') return 0
  const decision = state.prompts[0]?.player ?? state.activePlayer
  return actingSeatFor(state, decision) === 0 ? decision : 0
}

export function actingPlayer(state: GameState, action: Action): PlayerId {
  if (action.t === 'mulligan' || action.t === 'keepHand') {
    return !state.players[0].keptHand ? 0 : 1
  }
  // gifting time to a seat's clock is done BY the other seat
  if (action.t === 'addTime') return (1 - action.player) as PlayerId
  // Thaïs: the decision's owner may be piloted by the other seat — send as the seat
  // that actually decides so the local apply is legal (dispatch also remaps).
  const decision = action.t === 'prompt' ? (state.prompts[0]?.player ?? state.activePlayer) : state.activePlayer
  return actingSeatFor(state, decision)
}
