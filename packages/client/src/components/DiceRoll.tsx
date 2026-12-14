// The roll for the first turn: each player throws a d20, the higher roll goes first.
//
// The two results are already fixed when this opens (the game picks who goes first when it is created, and
// `openingRollFor` in the shared engine turns that into two numbers, the same for both players and for a
// replay). So the throw here decides nothing: it is the table ritual. A thrown die is simulated to rest
// first, in one go, and the face that ends on top is given the number it has to show; then that same
// simulation is played back. The numbers on the die therefore never change while it rolls.
//
// No 3D library: a d20 is 20 flat triangles, drawn on a 2D canvas with a perspective divide. The shape
// and the physics of a throw are in ../dice.ts.
import { useEffect, useRef, useState } from 'react'
import { sfx } from '../sfx'
import {
  add, mul, sub, dot, cross, norm, qnorm, rot, spin, simulate, topFace,
  VERTS, FACES, CENTROIDS, NORMALS, INRADIUS, PRINTED,
  type V, type Q, type Body, type Frame, type Table,
} from '../dice'

interface Die {
  body: Body
  /** hover: waiting above the table · held: in the player's fingers · rolling: playing back a throw · rest: lying still */
  state: 'hover' | 'held' | 'rolling' | 'rest'
  /** the number each face shows */
  labels: number[]
  /** the number this die has to end on */
  target: number
  frames: Frame[]
  thrownAt: number
  home: V
  dark: string
  light: string
  ink: string
}

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
function shade(dark: string, light: string, k: number): string {
  const a = hex(dark)
  const b = hex(light)
  const m = (i: number) => Math.round(a[i] + (b[i] - a[i]) * k)
  return `rgb(${m(0)},${m(1)},${m(2)})`
}

const LIGHT: V = norm([-0.35, -0.5, 0.8])

function drawDie(g: CanvasRenderingContext2D, die: Die, t: Table, dpr: number, glowTop: boolean): void {
  const R = t.r
  const cam: V = [t.w / 2, t.h / 2, Math.max(t.w, t.h) * 1.5]
  const project = (p: V): [number, number] => {
    const s = cam[2] / (cam[2] - p[2])
    return [cam[0] + (p[0] - cam[0]) * s, cam[1] + (p[1] - cam[1]) * s]
  }
  const { p, q } = die.body
  // shadow on the table: further off and softer the higher the die is
  const lift = Math.max(0, p[2] - INRADIUS * R)
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.beginPath()
  g.ellipse(p[0] + lift * 0.16, p[1] + lift * 0.22, R * (0.92 + lift / 500), R * (0.8 + lift / 500), 0, 0, Math.PI * 2)
  g.fillStyle = `rgba(0,0,0,${Math.max(0.1, 0.42 - lift / 700)})`
  g.fill()

  const world = VERTS.map((v) => add(p, mul(rot(q, v), R)))
  const top = glowTop ? topFace(q) : -1
  for (let f = 0; f < 20; f++) {
    const n = rot(q, NORMALS[f])
    const centre = add(p, mul(rot(q, CENTROIDS[f]), R))
    if (dot(n, sub(cam, centre)) <= 0) continue // faces the table
    const [a, b, c] = FACES[f].map((i) => project(world[i]))
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.beginPath()
    g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.closePath()
    g.fillStyle = shade(die.dark, die.light, 0.12 + 0.88 * Math.max(0, dot(n, LIGHT)))
    g.fill()
    g.lineJoin = 'round'
    g.lineWidth = f === top ? 3 : 1.2
    g.strokeStyle = f === top ? '#ffe9a8' : 'rgba(255,255,255,0.28)'
    g.stroke()
    // the number lies in the plane of its face: map the page's axes onto the face's own
    const up = norm(sub(world[FACES[f][0]], centre))
    const o = project(centre)
    const px = project(add(centre, cross(n, up)))
    const py = project(sub(centre, up))
    let x: [number, number] = [px[0] - o[0], px[1] - o[1]]
    const y: [number, number] = [py[0] - o[0], py[1] - o[1]]
    if (x[0] * y[1] - x[1] * y[0] < 0) x = [-x[0], -x[1]] // never mirrored
    g.setTransform(dpr * x[0], dpr * x[1], dpr * y[0], dpr * y[1], dpr * o[0], dpr * o[1])
    const label = String(die.labels[f])
    const size = R * (label.length > 1 ? 0.36 : 0.42)
    g.font = `700 ${size}px Georgia, 'Times New Roman', serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = die.ink
    g.fillText(label, 0, R * 0.03)
    if (label === '6' || label === '9') g.fillRect(-size * 0.26, size * 0.5, size * 0.52, size * 0.08) // which way up
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
}

export interface DiceRollProps {
  /** what the viewing player's die lands on, and the opponent's (never equal) */
  myRoll: number
  oppRoll: number
  myName: string
  oppName: string
  /** address the viewing player as "you" (a game against the computer or online) */
  second: boolean
  /** two people at one screen: the second player throws their own die instead of it rolling by itself */
  bothThrow: boolean
  onDone: () => void
}

type Stage = 'throw0' | 'roll0' | 'throw1' | 'roll1' | 'done'

export default function DiceRoll({ myRoll, oppRoll, myName, oppName, second, bothThrow, onDone }: DiceRollProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const headRef = useRef<HTMLDivElement | null>(null)
  const footRef = useRef<HTMLDivElement | null>(null)
  const [stage, setStage] = useState<Stage>('throw0')
  const [shown, setShown] = useState<[number | null, number | null]>([null, null])
  const stageRef = useRef<Stage>('throw0')
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  /** thrown from the buttons: which die to throw for its player */
  const autoThrow = useRef<(i: 0 | 1) => void>(() => {})

  useEffect(() => {
    const canvas = canvasRef.current
    const g = canvas?.getContext?.('2d') ?? null
    if (!canvas || !g) { doneRef.current(); return } // nothing to draw on: straight to the game
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const table: Table = { w: 1, h: 1, r: 40, x0: 0, y0: 0, x1: 1, y1: 1, blocks: [] }
    let dpr = 1
    const mk = (target: number, dark: string, light: string, ink: string): Die => ({
      body: { p: [0, 0, 0], v: [0, 0, 0], q: qnorm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), w: [0, 0, 0] },
      state: 'hover', labels: [...PRINTED], target, frames: [], thrownAt: 0, home: [0, 0, 0], dark, light, ink,
    })
    const dice: [Die, Die] = [mk(myRoll, '#16245f', '#6f93ff', '#ffffff'), mk(oppRoll, '#5a1016', '#f0625a', '#fff4d6')]
    const timers: number[] = []
    const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)) }
    const go = (s: Stage) => { stageRef.current = s; setStage(s) }

    const layout = () => {
      // layout size, not the size on screen: the game is drawn scaled to fit the window
      table.w = Math.max(200, canvas.clientWidth)
      table.h = Math.max(200, canvas.clientHeight)
      table.r = Math.max(32, Math.min(72, Math.min(table.w, table.h) * 0.1))
      table.x0 = table.r * 0.9
      table.x1 = table.w - table.r * 0.9
      // the tray ends where the heading and the footer begin
      const head = headRef.current
      const foot = footRef.current
      table.y0 = head ? head.offsetTop + head.offsetHeight + 4 : Math.min(72, table.h * 0.12)
      table.y1 = foot ? foot.offsetTop - 4 : table.h - Math.min(150, table.h * 0.24)
      if (table.y1 - table.y0 < table.r * 3) { table.y0 = 0; table.y1 = table.h } // no room to speak of: use it all
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(table.w * dpr)
      canvas.height = Math.round(table.h * dpr)
      if (table.y1 - table.y0 > table.r * 7) {
        // mine near me, theirs across the table
        dice[0].home = [table.w / 2, table.y1 - table.r * 1.9, table.r * 1.5]
        dice[1].home = [table.w / 2, table.y0 + table.r * 1.9, table.r * 1.5]
      } else {
        // a low screen (a phone on its side): side by side
        const mid = (table.y0 + table.y1) / 2
        dice[0].home = [table.w * 0.32, mid, table.r * 1.5]
        dice[1].home = [table.w * 0.68, mid, table.r * 1.5]
      }
      for (const d of dice) {
        if (d.state === 'hover') d.body.p = [...d.home] as V
        else if (d.state === 'rest') d.body.p = [Math.min(table.x1 - table.r, Math.max(table.x0 + table.r, d.body.p[0])), Math.min(table.y1 - table.r, Math.max(table.y0 + table.r, d.body.p[1])), d.body.p[2]]
      }
    }
    layout()
    window.addEventListener('resize', layout)

    const landed = (i: 0 | 1) => {
      const d = dice[i]
      d.state = 'rest'
      d.body.p = [...d.frames[d.frames.length - 1].p] as V
      d.body.q = [...d.frames[d.frames.length - 1].q] as Q
      setShown((s) => (i === 0 ? [d.target, s[1]] : [s[0], d.target]))
      if (i === 0) {
        if (bothThrow) go('throw1')
        else { go('roll1'); later(() => throwDie(1, null), 500) }
      } else {
        go('done')
        later(() => doneRef.current(), 6000)
      }
    }

    /** let go of die `i` with the given velocity (null: a throw of its own from where it hovers) */
    const throwDie = (i: 0 | 1, flick: [number, number] | null) => {
      const d = dice[i]
      if (d.state === 'rolling' || d.state === 'rest') return
      let [vx, vy] = flick ?? [0, 0]
      let speed = Math.hypot(vx, vy)
      if (speed < 420) {
        // barely moved, or thrown for the player: send it toward the middle of the table
        const aim = Math.atan2((table.y0 + table.y1) / 2 - d.body.p[1], table.w / 2 - d.body.p[0]) + (Math.random() - 0.5) * 1.2
        const push = flick ? 520 : 900 + Math.random() * 500
        vx = Math.cos(aim) * push; vy = Math.sin(aim) * push; speed = push
      }
      const cap = 3000
      if (speed > cap) { vx *= cap / speed; vy *= cap / speed }
      const R = table.r
      const start: Body = {
        p: [...d.body.p] as V,
        v: [vx, vy, 260],
        q: d.body.q,
        // rolling the way it travels, plus a tumble of its own so no two throws are alike
        w: [vy / R * 0.9 + (Math.random() - 0.5) * 14, -vx / R * 0.9 + (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 16],
      }
      const other = dice[1 - i]
      // the other die is in the way, lying on the table or still waiting above it
      table.blocks = other.state === 'rest' || other.state === 'hover' ? [[...other.body.p] as V] : []
      d.frames = simulate(start, table)
      // the face that ends on top shows this die's number: trade labels with the face that had it
      const top = topFace(d.frames[d.frames.length - 1].q)
      const had = d.labels.indexOf(d.target)
      ;[d.labels[top], d.labels[had]] = [d.labels[had], d.labels[top]]
      d.state = 'rolling'
      d.thrownAt = performance.now()
      go(i === 0 ? 'roll0' : 'roll1')
      sfx('rolldie')
      if (calm) landed(i)
    }
    autoThrow.current = (i) => throwDie(i, null)

    // ── picking the die up and flicking it ──
    let grabbed: { i: 0 | 1; id: number; trail: { t: number; x: number; y: number }[]; at: [number, number] } | null = null
    const where = (e: PointerEvent): [number, number] => {
      const box = canvas.getBoundingClientRect() // on screen, after the game's scaling
      return [(e.clientX - box.left) * (table.w / (box.width || 1)), (e.clientY - box.top) * (table.h / (box.height || 1))]
    }
    const down = (e: PointerEvent) => {
      const i = stageRef.current === 'throw0' ? 0 : stageRef.current === 'throw1' ? 1 : null
      if (i === null || grabbed) return
      const [x, y] = where(e)
      const d = dice[i]
      if (Math.hypot(x - d.body.p[0], y - d.body.p[1]) > table.r * 1.7) return
      e.preventDefault()
      try { canvas.setPointerCapture(e.pointerId) } catch { /* not every browser */ }
      d.state = 'held'
      grabbed = { i, id: e.pointerId, trail: [{ t: performance.now(), x, y }], at: [x, y] }
    }
    const move = (e: PointerEvent) => {
      if (!grabbed || e.pointerId !== grabbed.id) return
      const [x, y] = where(e)
      grabbed.at = [x, y]
      grabbed.trail.push({ t: performance.now(), x, y })
      if (grabbed.trail.length > 12) grabbed.trail.shift()
    }
    const up = (e: PointerEvent) => {
      if (!grabbed || e.pointerId !== grabbed.id) return
      const { i, trail } = grabbed
      grabbed = null
      const now = performance.now()
      const recent = trail.filter((s) => now - s.t < 110)
      const first = recent[0]
      const last = recent[recent.length - 1]
      const span = first && last ? (last.t - first.t) / 1000 : 0
      throwDie(i, span > 0.008 ? [(last.x - first.x) / span, (last.y - first.y) / span] : [0, 0])
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)

    let raf = 0
    let before = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - before) / 1000)
      before = now
      for (const [i, d] of dice.entries()) {
        if (d.state === 'hover') {
          d.body.p = [d.home[0], d.home[1], d.home[2] + Math.sin(now / 420 + i * 2) * table.r * 0.12]
          d.body.q = spin(d.body.q, [0.5, 0.8, 0.3], dt)
        } else if (d.state === 'held' && grabbed) {
          const r = table.r
          const to: V = [Math.min(table.x1 - r, Math.max(table.x0 + r, grabbed.at[0])), Math.min(table.y1 - r, Math.max(table.y0 + r, grabbed.at[1])), r * 2.4]
          const follow = Math.min(1, dt * 22)
          const from = d.body.p
          d.body.p = add(from, mul(sub(to, from), follow))
          // it turns in the fingers, and rolls with the hand
          const vx = (d.body.p[0] - from[0]) / Math.max(dt, 1e-3)
          const vy = (d.body.p[1] - from[1]) / Math.max(dt, 1e-3)
          d.body.q = spin(d.body.q, [vy / r * 0.5 + 1.6, -vx / r * 0.5 + 2.3, 1.1], dt)
        } else if (d.state === 'rolling') {
          const at = Math.max(0, Math.floor(((now - d.thrownAt) / 1000) * 60)) // the frame clock can run a hair behind
          if (at >= d.frames.length - 1) landed(i as 0 | 1)
          else { d.body.p = d.frames[at].p; d.body.q = d.frames[at].q }
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, canvas.width, canvas.height)
      // lowest first, so a die in the air passes over one on the table
      for (const d of [...dice].sort((a, b) => a.body.p[2] - b.body.p[2])) drawDie(g, d, table, dpr, d.state === 'rest')
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      timers.forEach((t) => window.clearTimeout(t))
      window.removeEventListener('resize', layout)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
    }
    // the roll is set up once, for the game it opened on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const mine = second ? 'You' : myName
  const iWin = myRoll > oppRoll
  const waiting = stage === 'throw0' || stage === 'throw1'
  const thrower = stage === 'throw1' ? oppName : mine
  let line: string
  if (stage === 'done') line = iWin ? (second ? 'You go first!' : `${myName} goes first!`) : `${oppName} goes first.`
  else if (waiting) line = second && stage === 'throw0' ? 'Pick up your die and flick it across the table.' : `${thrower}: pick up your die and flick it across the table.`
  else line = stage === 'roll0' ? (second ? 'Your die is rolling…' : `${myName} rolls…`) : `${oppName} rolls…`

  return (
    <div className="diceroll" data-dice-roll data-stage={stage} role="dialog" aria-label="Roll for the first turn">
      <canvas ref={canvasRef} className="diceroll-table" />
      <div className="diceroll-head" ref={headRef}>
        <h3>Roll for the first turn</h3>
        <div className="diceroll-sub">Higher roll goes first.</div>
      </div>
      <div className="diceroll-foot" ref={footRef}>
        <div className="diceroll-scores" aria-live="polite">
          <span className="diceroll-score mine" data-dice-mine><b>{shown[0] ?? '–'}</b>{mine}</span>
          <span className="diceroll-score theirs" data-dice-theirs><b>{shown[1] ?? '–'}</b>{oppName}</span>
        </div>
        <div className={`diceroll-line ${stage === 'done' ? 'result' : ''}`} data-dice-line>{line}</div>
        <div className="diceroll-btns">
          {waiting && <button type="button" data-dice-auto onClick={() => autoThrow.current(stage === 'throw0' ? 0 : 1)}>🎲 Roll it for me</button>}
          {stage === 'done'
            ? <button type="button" className="primary" data-dice-continue autoFocus onClick={onDone}>Continue</button>
            : <button type="button" data-dice-skip onClick={onDone}>Skip</button>}
        </div>
      </div>
    </div>
  )
}
