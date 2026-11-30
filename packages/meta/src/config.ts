// Analysis settings. Defaults are sensible for preparing a Pro Tour; the team overrides them in
// config/team.json (target event, candidate decks, testing budget, how fast old results fade).
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { EventTier } from './types'
import type { TierRules } from './sources/tiers'
import type { ArticleSourceConfig } from './sources/articles'

export interface Candidate { name: string; deck: string | object; notes?: string }

export interface MetaConfig {
  targetEvent: { name: string; date?: string; format?: string }
  /** analysis date; default today */
  asOf?: string
  /** results this many days old count half as much */
  halfLifeDays: number
  /** ignore events older than this */
  windowDays: number
  /** "recent" window for momentum and trends */
  recentDays: number
  /** how much each tier's results say about a Pro Tour field */
  tierWeights: Record<EventTier, number>
  /** how the projected field blends its signals (normalized at use) */
  projection: { topCut: number; fullField: number; pso: number; momentum: number; buzz: number }
  /** weight of a match by its origin when estimating matchups */
  matchWeights: { tournament: number; testing: number; sim: number }
  candidates: Candidate[]
  testingHours: number
  /** warn when the newest tournament result is older than this many days */
  staleAfterDays: number
  /** warn when the PSO release in use is older than this (PSO releases about twice a month) */
  psoStaleAfterDays: number
  tierRules?: TierRules
  articles?: ArticleSourceConfig
}

export const DEFAULT_CONFIG: MetaConfig = {
  targetEvent: { name: 'Next Pro Tour', format: 'constructed' },
  halfLifeDays: 28,
  windowDays: 150,
  recentDays: 30,
  tierWeights: { premier: 1.6, regional: 1.0, local: 0.6, online: 0.45, social: 0.2, testing: 0 },
  projection: { topCut: 0.5, fullField: 0.2, pso: 0.3, momentum: 0.5, buzz: 0.1 },
  matchWeights: { tournament: 1, testing: 0.6, sim: 0.25 },
  candidates: [],
  testingHours: 40,
  staleAfterDays: 21,
  psoStaleAfterDays: 21,
}

export const CONFIG_DIR = resolve(import.meta.dirname, '../config')

function readJson<T>(file: string): Partial<T> {
  const p = resolve(CONFIG_DIR, file)
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Partial<T>) : {}
}

export function loadConfig(overrides: Partial<MetaConfig> = {}): MetaConfig {
  const team = readJson<MetaConfig>('team.json')
  const sources = readJson<{ tierRules?: TierRules; articles?: ArticleSourceConfig }>('sources.json')
  const merged: MetaConfig = {
    ...DEFAULT_CONFIG,
    ...team,
    ...overrides,
    tierWeights: { ...DEFAULT_CONFIG.tierWeights, ...team.tierWeights, ...overrides.tierWeights },
    projection: { ...DEFAULT_CONFIG.projection, ...team.projection, ...overrides.projection },
    matchWeights: { ...DEFAULT_CONFIG.matchWeights, ...team.matchWeights, ...overrides.matchWeights },
    targetEvent: { ...DEFAULT_CONFIG.targetEvent, ...team.targetEvent, ...overrides.targetEvent },
    tierRules: sources.tierRules,
    articles: sources.articles,
  }
  return merged
}

export const today = () => new Date().toISOString().slice(0, 10)
