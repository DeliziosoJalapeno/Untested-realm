// How much an event tells us about a Pro Tour field. Sources only say "Regional / Local / Online"; we lift
// the premier circuit (Pro Tour, Worlds, Nationals, Grand Contests, SCG CONs, Gen Con) above ordinary
// regionals by name, and anything can be re-tiered by hand in config/sources.json.
import type { EventTier } from '../types'

export interface TierRules {
  /** regexes (case-insensitive) on the event name → tier; checked in order, first match wins */
  byName?: { pattern: string; tier: EventTier }[]
}

export const DEFAULT_TIER_RULES: Required<TierRules> = {
  byName: [
    { pattern: 'pro tour|world championship|worlds|nationals|national championship|continental', tier: 'premier' },
    { pattern: 'grand contest|scg ?con|gen ?con', tier: 'premier' },
    { pattern: 'cornerstone championship|explorer series|regional', tier: 'regional' },
    { pattern: 'online|webcam|discord|pso\\b|play sorcery online', tier: 'online' },
    { pattern: 'casual|social|learn to play|meetup', tier: 'social' },
  ],
}

export function classifyTier(name: string, siteTier?: string, rules?: TierRules): EventTier {
  for (const r of [...(rules?.byName ?? []), ...DEFAULT_TIER_RULES.byName]) {
    if (new RegExp(r.pattern, 'i').test(name)) return r.tier
  }
  const t = (siteTier ?? '').toLowerCase()
  if (t.includes('regional')) return 'regional'
  if (t.includes('online')) return 'online'
  if (t.includes('social')) return 'social'
  return 'local'
}
