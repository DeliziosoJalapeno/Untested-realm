// The d20 of the roll for the first turn (components/DiceRoll.tsx): its shape, its numbers, and the physics
// of a throw. No 3D library: the die is one rigid body whose 12 corners bounce off the table and the walls
// of the tray, simulated to rest in one go and then played back.

export type V = [number, number, number]
export type Q = [number, number, number, number] // w, x, y, z

export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: V): number => Math.hypot(a[0], a[1], a[2])
export const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

const qmul = (a: Q, b: Q): Q => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
]
export const qnorm = (q: Q): Q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l] }
const qaxis = (axis: V, angle: number): Q => { const a = norm(axis); const s = Math.sin(angle / 2); return [Math.cos(angle / 2), a[0] * s, a[1] * s, a[2] * s] }
/** rotate `v` by the unit quaternion `q` */
export function rot(q: Q, v: V): V {
  const u: V = [q[1], q[2], q[3]]
  const t = mul(cross(u, v), 2)
  return add(add(v, mul(t, q[0])), cross(u, t))
}
/** advance an orientation by the angular velocity `w` (world space) over `dt` */
export function spin(q: Q, w: V, dt: number): Q {
  const d = qmul([0, w[0], w[1], w[2]], q)
  return qnorm([q[0] + d[0] * dt * 0.5, q[1] + d[1] * dt * 0.5, q[2] + d[2] * dt * 0.5, q[3] + d[3] * dt * 0.5])
}
/** the shortest rotation that takes direction `from` onto direction `to` */
function qbetween(from: V, to: V): Q {
  const c = Math.max(-1, Math.min(1, dot(from, to)))
  const axis = cross(from, to)
  if (len(axis) < 1e-6) return c > 0 ? [1, 0, 0, 0] : qaxis([1, 0, 0], Math.PI)
  return qaxis(axis, Math.acos(c))
}

// ── the die: an icosahedron with corners at distance 1 from its centre ──
const PHI = (1 + Math.sqrt(5)) / 2
export const VERTS: V[] = ([
  [0, 1, PHI], [0, -1, PHI], [0, 1, -PHI], [0, -1, -PHI],
  [1, PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [-1, -PHI, 0],
  [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1],
] as V[]).map(norm)
const EDGE = 2 / Math.sqrt(1 + PHI * PHI)
export const FACES: [number, number, number][] = []
for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
  const near = (a: number, b: number) => Math.abs(len(sub(VERTS[a], VERTS[b])) - EDGE) < 1e-6
  if (!near(i, j) || !near(j, k) || !near(i, k)) continue
  const outward = dot(cross(sub(VERTS[j], VERTS[i]), sub(VERTS[k], VERTS[i])), VERTS[i]) > 0
  FACES.push(outward ? [i, j, k] : [i, k, j])
}
export const CENTROIDS: V[] = FACES.map(([a, b, c]) => mul(add(add(VERTS[a], VERTS[b]), VERTS[c]), 1 / 3))
export const NORMALS: V[] = CENTROIDS.map(norm)
/** centre-to-face distance: how high the centre sits when the die lies flat */
export const INRADIUS = len(CENTROIDS[0])
/** the numbers as printed: opposite faces add up to 21, as on a real d20 */
export const PRINTED: number[] = (() => {
  const out: number[] = new Array(20).fill(0)
  const lows = [20, 2, 8, 14, 12, 6, 4, 18, 16, 10]
  let n = 0
  for (let f = 0; f < 20; f++) {
    if (out[f]) continue
    const opposite = NORMALS.findIndex((m) => dot(m, NORMALS[f]) < -0.999)
    out[f] = lows[n]
    out[opposite] = 21 - lows[n]
    n++
  }
  return out
})()

export interface Body { p: V; v: V; q: Q; w: V }
export interface Frame { p: V; q: Q }
/** the tray: `x0…y1` are its walls (inside the screen's edges, clear of the heading and the buttons) */
export interface Table { w: number; h: number; r: number; x0: number; y0: number; x1: number; y1: number; blocks: V[] }

const GRAVITY = 2600
const STEP = 1 / 240
const FRAME_EVERY = 4 // one recorded frame per 4 steps: 60 a second

/** the face lying most squarely toward the viewer */
export function topFace(q: Q): number {
  let best = 0
  let bz = -2
  for (let f = 0; f < 20; f++) { const z = rot(q, NORMALS[f])[2]; if (z > bz) { bz = z; best = f } }
  return best
}

/** one physics step. Returns true when a corner is on the table. */
function step(b: Body, t: Table, dt: number): boolean {
  const R = t.r
  const invI = 1 / (0.4 * R * R) // a ball's inertia; the icosahedron's is the same in every direction too
  b.v[2] -= GRAVITY * dt
  b.p = add(b.p, mul(b.v, dt))
  b.q = spin(b.q, b.w, dt)
  // the table, then the tray's four walls: each is "n·x ≥ d"
  const planes: { n: V; d: number; bounce: number }[] = [
    { n: [0, 0, 1], d: 0, bounce: 0.42 },
    { n: [1, 0, 0], d: t.x0, bounce: 0.55 },
    { n: [-1, 0, 0], d: -t.x1, bounce: 0.55 },
    { n: [0, 1, 0], d: t.y0, bounce: 0.55 },
    { n: [0, -1, 0], d: -t.y1, bounce: 0.55 },
  ]
  let grounded = false
  for (let pi = 0; pi < planes.length; pi++) {
    const { n, d, bounce } = planes[pi]
    let deepest = 0
    for (let i = 0; i < 12; i++) {
      const r = mul(rot(b.q, VERTS[i]), R)
      const depth = d - dot(n, add(b.p, r))
      if (depth <= 0) continue
      if (pi === 0) grounded = true
      if (depth > deepest) deepest = depth
      const vn = dot(add(b.v, cross(b.w, r)), n)
      if (vn >= 0) continue
      const rn = cross(r, n)
      const j = (-(1 + (vn < -60 ? bounce : 0)) * vn) / (1 + invI * dot(rn, rn))
      b.v = add(b.v, mul(n, j))
      b.w = add(b.w, mul(cross(r, mul(n, j)), invI))
      // friction on the table: stop the corner sliding, as far as the grip allows
      const u = add(b.v, cross(b.w, r))
      const slide = sub(u, mul(n, dot(u, n)))
      const speed = len(slide)
      if (pi === 0 && speed > 1e-6) { // the walls are smooth, so a die cannot stay propped against one
        const dir = mul(slide, 1 / speed)
        const rt = cross(r, dir)
        const jt = Math.min(speed / (1 + invI * dot(rt, rt)), 0.55 * j)
        b.v = sub(b.v, mul(dir, jt))
        b.w = sub(b.w, mul(cross(r, mul(dir, jt)), invI))
      }
    }
    if (deepest > 0) b.p = add(b.p, mul(n, deepest))
  }
  // a die already lying on the table is in the way: bounce off it like off a ball
  for (const c of t.blocks) {
    const away = sub(b.p, c)
    const gap = len(away)
    const reach = 1.7 * R
    if (gap >= reach || gap < 1e-6) continue
    const n = mul(away, 1 / gap)
    const vn = dot(b.v, n)
    if (vn < 0) b.v = sub(b.v, mul(n, 1.5 * vn))
    b.p = add(b.p, mul(n, reach - gap))
  }
  const drag = grounded ? 1 - 1.4 * dt : 1 - 0.1 * dt
  const twist = grounded ? 1 - 2.2 * dt : 1 - 0.2 * dt
  b.v = [b.v[0] * drag, b.v[1] * drag, b.v[2]]
  b.w = mul(b.w, twist)
  return grounded
}

/** Throw the die and follow it until it lies still. The last frames ease it exactly flat. */
export function simulate(start: Body, t: Table): Frame[] {
  const b: Body = { p: [...start.p] as V, v: [...start.v] as V, q: [...start.q] as Q, w: [...start.w] as V }
  const frames: Frame[] = []
  let still = 0
  for (let i = 0; i < 240 * 12; i++) {
    const grounded = step(b, t, STEP)
    if (i % FRAME_EVERY === 0) frames.push({ p: [...b.p] as V, q: [...b.q] as Q })
    const calm = grounded && len(b.v) < 14 && len(b.w) < 0.6
    still = calm ? still + STEP : 0
    if (still > 0.18 && rot(b.q, NORMALS[topFace(b.q)])[2] > 0.985) break
    if (still > 0.7) break // wedged at a slight tilt: the ease below lays it down
  }
  const top = topFace(b.q)
  const flat = qnorm(qmul(qbetween(rot(b.q, NORMALS[top]), [0, 0, 1]), b.q))
  const rest: V = [b.p[0], b.p[1], INRADIUS * t.r]
  for (let i = 1; i <= 10; i++) {
    const k = i / 10
    const q = qnorm([b.q[0] + (flat[0] - b.q[0]) * k, b.q[1] + (flat[1] - b.q[1]) * k, b.q[2] + (flat[2] - b.q[2]) * k, b.q[3] + (flat[3] - b.q[3]) * k])
    frames.push({ p: add(b.p, mul(sub(rest, b.p), k)), q })
  }
  return frames
}
