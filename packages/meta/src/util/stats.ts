// Small-sample statistics. Sorcery events are small and decks are many, so almost every rate here is
// built on a handful of results; everything is shrunk toward a prior and carries its uncertainty.

/** Posterior mean of a rate with a Beta prior centred on `prior` worth `k` pseudo-observations. */
export function shrinkRate(successes: number, trials: number, prior = 0.5, k = 10): number {
  return (successes + prior * k) / (trials + k)
}

/** Wilson score interval (95%) for a proportion. */
export function wilson(successes: number, trials: number, z = 1.96): [number, number] {
  if (trials <= 0) return [0, 1]
  const p = successes / trials
  const d = 1 + (z * z) / trials
  const c = p + (z * z) / (2 * trials)
  const r = z * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials))
  return [Math.max(0, (c - r) / d), Math.min(1, (c + r) / d)]
}

/** Bill James' log5: chance A beats B from each one's win rate against an average field. */
export function log5(pa: number, pb: number): number {
  const num = pa - pa * pb
  const den = pa + pb - 2 * pa * pb
  return den === 0 ? 0.5 : num / den
}

/** Exponential recency weight with the given half-life in days. */
export function recencyWeight(ageDays: number, halfLifeDays: number): number {
  if (ageDays < 0) return 1
  return Math.pow(0.5, ageDays / halfLifeDays)
}

export const daysBetween = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 86400000

export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0, na = 0, nb = 0
  for (const [k, v] of a) { na += v * v; const w = b.get(k); if (w) dot += v * w }
  for (const v of b.values()) nb += v * v
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

export const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d
export const pct = (x: number, d = 1) => round(x * 100, d)
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
