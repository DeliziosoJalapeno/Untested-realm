import { useState } from 'react'
import { sfx, sfxMuted, setSfxMuted, sfxVolume, setSfxVolume } from '../sfx'
import { getSetting, setSetting, markHomepageQualityChosen, type CoordSystem, type ReplayVisibility, type HomepageQuality, type Playmat, type TablePace } from '../settings'
import { fmtCoord } from '../coords'
import { markUnlocked } from '../achievements'

const HOMEPAGE_OPTIONS: { value: HomepageQuality; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'boring', label: 'Boring' },
  { value: 'low', label: 'Low' },
]

// the playmat under the realm; `swatch` is the little preview chip (the mat itself is styles.css .mat-*)
const PLAYMAT_OPTIONS: { value: Playmat; label: string }[] = [
  { value: 'felt', label: 'Green felt' },
  { value: 'ocean', label: 'Blue felt' },
  { value: 'wood', label: 'Wood' },
  { value: 'classic', label: 'Classic' },
]
// the computer's pace in vs-computer games
const PACE_OPTIONS: { value: TablePace; label: string; hint: string }[] = [
  { value: 'quick', label: 'Quick', hint: '0.5 s' },
  { value: 'table', label: 'At the table', hint: '1 s + lift' },
  { value: 'relaxed', label: 'Relaxed', hint: '1.5 s + lift' },
]

// (0,0), (2,1) and (4,3) rendered in each system — a live preview of what board squares will read as
const COORD_OPTIONS: { value: CoordSystem; label: string }[] = [
  { value: 'chess', label: 'Chess' },
  { value: 'standard', label: 'Standard' },
  { value: 'cartesian', label: 'Cartesian' },
]
// how much a replay reveals: spectator (both hands hidden) / one player's side / everything
const REPLAY_OPTIONS: { value: ReplayVisibility; label: string }[] = [
  { value: 'off', label: 'Spectator' },
  { value: 'perspective', label: 'Player' },
  { value: 'on', label: 'Reveal all' },
]

/** Small preferences dialog shared by the home screen and the in-game rail. Sound is backed by sfx.ts;
 *  the rest by settings.ts. Both persist immediately, so changes apply without a Save button. */
export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const [sound, setSound] = useState(!sfxMuted())
  const [vol, setVol] = useState(Math.round(sfxVolume() * 100))
  const [oppPopup, setOppPopup] = useState(getSetting('opponentPlayPopup'))
  const [flipOpp, setFlipOpp] = useState(getSetting('flipOpponentCards'))
  const [coords, setCoords] = useState<CoordSystem>(getSetting('coordSystem'))
  const [replayVis, setReplayVis] = useState<ReplayVisibility>(getSetting('replayVisibility'))
  const [quality, setQuality] = useState<HomepageQuality>(getSetting('homepageQuality'))
  const [mat, setMat] = useState<Playmat>(getSetting('playmat'))
  const [table3d, setTable3d] = useState<boolean>(getSetting('tableView'))
  const [guideOn, setGuideOn] = useState<boolean>(getSetting('showGuide'))
  const [diceOn, setDiceOn] = useState<boolean>(getSetting('openingDiceRoll'))
  const [pace, setPace] = useState<TablePace>(getSetting('tablePace'))
  const [trail, setTrail] = useState(getSetting('showBotTrail'))

  function chooseQuality(q: HomepageQuality) {
    setQuality(q)
    markHomepageQualityChosen() // BEFORE setSetting: an explicit pick is honored everywhere (incl. mobile,
    setSetting('homepageQuality', q) // which otherwise defaults to 'boring'); setSetting notifies the live home screen
    // switching to the hand-drawn meme cover earns the "Paint supremacy" achievement
    if (q === 'low') {
      const fresh = markUnlocked(['paint-supremacy'])
      if (fresh.length) window.dispatchEvent(new CustomEvent('achv-earned', { detail: fresh }))
    }
  }

  return (
    <>
      <div className="settings-backdrop" onClick={onClose} />
      <div className="modal settings-modal">
        <h3>⚙ Settings</h3>
        <label className="settings-row" title="Card sounds and game cues: draws, plays, blows landing, wounds, deaths, the turn bell, victory and defeat">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => { const on = e.target.checked; setSound(on); setSfxMuted(!on); if (on) sfx('yourTurn') }}
          />
          <span>🔊 Sound effects</span>
        </label>
        {sound && (
          <label className="settings-row settings-volume" title="How loud the sound effects play">
            <span>Volume</span>
            <input
              type="range" min={0} max={100} step={5} value={vol} data-setting-volume
              aria-label="Sound effects volume"
              onChange={(e) => { const v = Number(e.target.value); setVol(v); setSfxVolume(v / 100) }}
              onPointerUp={() => sfx('strike')}
              onKeyUp={() => sfx('strike')}
            />
            <span className="settings-volnum">{vol}%</span>
          </label>
        )}
        <label className="settings-row" title="The big card popup shown in the centre when your opponent plays a card.">
          <input
            type="checkbox"
            checked={oppPopup}
            onChange={(e) => { setOppPopup(e.target.checked); setSetting('opponentPlayPopup', e.target.checked) }}
          />
          <span>🎴 Popup when the opponent plays a card</span>
        </label>
        <label className="settings-row" title="Show the opponent's cards upside-down on the board — facing them, the way they sit across a real table.">
          <input
            type="checkbox"
            data-setting-flipopp
            checked={flipOpp}
            onChange={(e) => { setFlipOpp(e.target.checked); setSetting('flipOpponentCards', e.target.checked) }}
          />
          <span>🙃 Opponent's cards upside-down</span>
        </label>
        <label className="settings-row" title="After the computer's turn, its moves (arrows), new cards, damage and deaths stay marked on the board, and its actions are listed above the log, until its next turn.">
          <input
            type="checkbox"
            data-setting-bottrail
            checked={trail}
            onChange={(e) => { setTrail(e.target.checked); setSetting('showBotTrail', e.target.checked) }}
          />
          <span>🧭 Mark the computer's last turn on the board</span>
        </label>
        <label className="settings-row" title="The realm lies on a table, tilted away from you in 3D. Turn it off for the flat, top-down board. Phones always use the flat board.">
          <input
            type="checkbox"
            data-setting-tableview
            checked={table3d}
            onChange={(e) => { setTable3d(e.target.checked); setSetting('tableView', e.target.checked) }}
          />
          <span>🎲 3D table view (desktop)</span>
        </label>
        <label className="settings-row" title="On your turn, the top bar says in one line what you can do now: play a site, cast a card, move or attack.">
          <input
            type="checkbox"
            data-setting-guide
            checked={guideOn}
            onChange={(e) => { setGuideOn(e.target.checked); setSetting('showGuide', e.target.checked) }}
          />
          <span>🧭 Show the guide (what you can do now)</span>
        </label>
        <label className="settings-row" title="At the start of a game, pick up a d20 and flick it across the table to see who goes first. Off: the game goes straight to your opening hand.">
          <input
            type="checkbox"
            data-setting-dice
            checked={diceOn}
            onChange={(e) => { setDiceOn(e.target.checked); setSetting('openingDiceRoll', e.target.checked) }}
          />
          <span>🎲 Roll a die for the first turn</span>
        </label>
        <div className="settings-row settings-coords" title="What the realm sits on. The empty squares are printed on the mat as zones.">
          <span>🟩 Playmat</span>
          <div className="coord-choices">
            {PLAYMAT_OPTIONS.map((o) => (
              <button
                key={o.value}
                data-playmat={o.value}
                className={`coord-choice ${mat === o.value ? 'selected' : ''}`}
                onClick={() => { setMat(o.value); setSetting('playmat', o.value) }}
              >
                <span className={`mat-swatch mat-${o.value}`} aria-hidden="true" />
                <span className="coord-name">{o.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row settings-coords" title="How quickly the computer plays its turn. At the table: a person's pace — it lifts a card out of its hand before playing it. Step-through (⏸) still waits for your click.">
          <span>⏱ Computer's pace</span>
          <div className="coord-choices">
            {PACE_OPTIONS.map((o) => (
              <button
                key={o.value}
                data-pace={o.value}
                className={`coord-choice ${pace === o.value ? 'selected' : ''}`}
                onClick={() => { setPace(o.value); setSetting('tablePace', o.value) }}
              >
                <span className="coord-name">{o.label}</span>
                <span className="coord-sample">{o.hint}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row settings-coords" title="How much a replay reveals. Spectator: both players' hands & collections hidden. Player: watch from one side — their cards shown, the opponent's hidden (use the replay's 👁 flip to switch). Reveal all: see everything.">
          <span>👁 Replay visibility</span>
          <div className="coord-choices">
            {REPLAY_OPTIONS.map((o) => (
              <button
                key={o.value}
                className={`coord-choice ${replayVis === o.value ? 'selected' : ''}`}
                onClick={() => { setReplayVis(o.value); setSetting('replayVisibility', o.value) }}
              >
                <span className="coord-name">{o.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row settings-coords" title="How board squares are named everywhere — the board overlay, the game log, and prompts (e.g. a movement path).">
          <span>🧭 Board coordinates</span>
          <div className="coord-choices">
            {COORD_OPTIONS.map((o) => (
              <button
                key={o.value}
                className={`coord-choice ${coords === o.value ? 'selected' : ''}`}
                onClick={() => { setCoords(o.value); setSetting('coordSystem', o.value) }}
              >
                <span className="coord-name">{o.label}</span>
                <span className="coord-sample">{fmtCoord(2, 1, o.value)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row settings-coords" title="Home-screen look.">
          <span>🖼 Homepage quality</span>
          <div className="coord-choices">
            {HOMEPAGE_OPTIONS.map((o) => (
              <button
                key={o.value}
                className={`coord-choice ${quality === o.value ? 'selected' : ''}`}
                onClick={() => chooseQuality(o.value)}
              >
                <span className="coord-name">{o.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-actions"><button onClick={onClose}>Close</button></div>
      </div>
    </>
  )
}
