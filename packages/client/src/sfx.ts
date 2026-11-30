// Sound effects. Two kinds:
//  - SAMPLES: card sounds from Cockatrice's open-source set (public/sfx/, GPL v2: see ATTRIBUTION.txt).
//    One preloaded <audio> per cue, cloned to play so rapid repeats overlap.
//  - SYNTHS: short cues made on the spot with the Web Audio API (a strike, a wound, a death, the turn
//    chime, victory and defeat, a card landing). No files, so nothing to license or download.
// A persisted mute toggle and volume apply to both. Every failure (autoplay policy before the first
// gesture, a missing file, no Web Audio) is swallowed: sound is never allowed to break the game.
export type SampleKey = 'cuckoo' | 'draw' | 'error' | 'play' | 'rolldie' | 'shuffle' | 'tap' | 'untap'
export type SynthKey = 'strike' | 'hurt' | 'death' | 'yourTurn' | 'theirTurn' | 'victory' | 'defeat' | 'land' | 'click'
export type SfxKey = SampleKey | SynthKey

const FILES: Record<SampleKey, string> = {
  cuckoo: '/sfx/cuckoo.wav',          // (kept for old callers; turns now use the synth chime)
  draw: '/sfx/draw.wav',              // drawing card(s)
  error: '/sfx/error.wav',            // the red error message
  play: '/sfx/playcard.wav',          // a card is cast / played
  rolldie: '/sfx/rolldie.wav',        // any random outcome
  shuffle: '/sfx/shuffle.wav',        // shuffling
  tap: '/sfx/tap.wav',                // tapping
  untap: '/sfx/untap.wav',            // untapping
}

const STORE_KEY = 'sorcery-sfx'
const VOL_KEY = 'sorcery-sfx-volume'
let muted = (() => { try { return localStorage.getItem(STORE_KEY) === 'off' } catch { return false } })()
let volume = (() => { try { const v = Number(localStorage.getItem(VOL_KEY)); return Number.isFinite(v) && localStorage.getItem(VOL_KEY) !== null ? Math.min(1, Math.max(0, v)) : 0.5 } catch { return 0.5 } })()

// one preloaded base element per sample; cloned on play so overlapping repeats don't cut each other off
const bases: Partial<Record<SampleKey, HTMLAudioElement>> = {}
function base(key: SampleKey): HTMLAudioElement {
  let b = bases[key]
  if (!b) { b = new Audio(FILES[key]); b.preload = 'auto'; b.volume = volume; bases[key] = b }
  return b
}

// ---- synthesized cues ----
let ctx: AudioContext | null = null
function audio(): AudioContext | null {
  try {
    const AC = (window as any).AudioContext ?? (window as any).webkitAudioContext
    if (!AC) return null
    ctx ??= new AC() as AudioContext
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    return ctx
  } catch { return null }
}

/** one enveloped oscillator note: `type` wave at `freq` Hz (sliding to `to`), starting `at` s from now */
function tone(c: AudioContext, out: AudioNode, o: { type?: OscillatorType; freq: number; to?: number; at?: number; dur: number; gain: number }) {
  const t0 = c.currentTime + (o.at ?? 0)
  const osc = c.createOscillator(), g = c.createGain()
  osc.type = o.type ?? 'sine'
  osc.frequency.setValueAtTime(o.freq, t0)
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(o.gain, t0 + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur)
  osc.connect(g).connect(out)
  osc.start(t0); osc.stop(t0 + o.dur + 0.05)
}

/** a burst of filtered noise (impacts, whooshes) */
function noise(c: AudioContext, out: AudioNode, o: { at?: number; dur: number; gain: number; freq: number; q?: number; sweepTo?: number }) {
  const t0 = c.currentTime + (o.at ?? 0)
  const len = Math.max(1, Math.floor(c.sampleRate * o.dur))
  const buf = c.createBuffer(1, len, c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = c.createBufferSource(); src.buffer = buf
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = o.q ?? 1.2
  f.frequency.setValueAtTime(o.freq, t0)
  if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t0 + o.dur)
  const g = c.createGain(); g.gain.setValueAtTime(o.gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur)
  src.connect(f).connect(g).connect(out)
  src.start(t0); src.stop(t0 + o.dur + 0.05)
}

const SYNTHS: Record<SynthKey, (c: AudioContext, out: AudioNode) => void> = {
  // a blow landing: a low thud under a short crack
  strike: (c, o) => { tone(c, o, { type: 'triangle', freq: 150, to: 55, dur: 0.22, gain: 0.9 }); noise(c, o, { dur: 0.09, gain: 0.5, freq: 1800 }) },
  // an Avatar wounded: a duller, darker hit
  hurt: (c, o) => { tone(c, o, { type: 'sine', freq: 110, to: 48, dur: 0.35, gain: 0.9 }); noise(c, o, { dur: 0.16, gain: 0.35, freq: 420, q: 0.8 }) },
  // a minion dies: a falling, hollow tone
  death: (c, o) => { tone(c, o, { type: 'sawtooth', freq: 330, to: 70, dur: 0.6, gain: 0.18 }); tone(c, o, { type: 'sine', freq: 165, to: 40, dur: 0.7, gain: 0.5 }) },
  // your turn: a bright two-note bell
  yourTurn: (c, o) => { tone(c, o, { freq: 784, dur: 0.6, gain: 0.35 }); tone(c, o, { freq: 1175, at: 0.12, dur: 0.8, gain: 0.3 }); tone(c, o, { freq: 1568, at: 0.12, dur: 0.5, gain: 0.08 }) },
  // the opponent's turn: one low, soft bell
  theirTurn: (c, o) => { tone(c, o, { freq: 392, dur: 0.7, gain: 0.22 }); tone(c, o, { freq: 588, dur: 0.5, gain: 0.06 }) },
  // victory: a rising arpeggio
  victory: (c, o) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, o, { type: 'triangle', freq: f, at: i * 0.13, dur: 0.55 + i * 0.1, gain: 0.35 })) },
  // defeat: a slow falling line
  defeat: (c, o) => { [392, 349, 311, 262].forEach((f, i) => tone(c, o, { type: 'triangle', freq: f, at: i * 0.22, dur: 0.6, gain: 0.3 })) },
  // a card landing on the realm: a soft whoosh and tap
  land: (c, o) => { noise(c, o, { dur: 0.22, gain: 0.25, freq: 900, sweepTo: 2600, q: 0.7 }); tone(c, o, { type: 'triangle', freq: 220, to: 120, at: 0.18, dur: 0.12, gain: 0.35 }) },
  // a menu or button tick
  click: (c, o) => { tone(c, o, { type: 'square', freq: 1400, to: 900, dur: 0.04, gain: 0.06 }) },
}
const isSynth = (k: SfxKey): k is SynthKey => k in SYNTHS

/** Play a sound cue (no-op when muted). Safe to call from render effects. */
export function sfx(key: SfxKey): void {
  if (muted || volume <= 0) return
  try {
    if (isSynth(key)) {
      const c = audio()
      if (!c) return
      const out = c.createGain(); out.gain.value = volume * 0.8; out.connect(c.destination)
      SYNTHS[key](c, out)
      return
    }
    const a = base(key).cloneNode(true) as HTMLAudioElement
    a.volume = volume
    void a.play().catch(() => { /* autoplay blocked until first gesture — ignore */ })
  } catch { /* ignore */ }
}

export function sfxMuted(): boolean { return muted }
export function setSfxMuted(m: boolean): void {
  muted = m
  try { localStorage.setItem(STORE_KEY, m ? 'off' : 'on') } catch { /* ignore */ }
}

/** 0–1 */
export function sfxVolume(): number { return volume }
export function setSfxVolume(v: number): void {
  volume = Math.min(1, Math.max(0, v))
  for (const b of Object.values(bases)) if (b) b.volume = volume
  try { localStorage.setItem(VOL_KEY, String(volume)) } catch { /* ignore */ }
}

/** Warm the cache so the first real cue has no fetch delay (call once, after mount). */
export function preloadSfx(): void {
  for (const k of Object.keys(FILES) as SampleKey[]) base(k)
}
