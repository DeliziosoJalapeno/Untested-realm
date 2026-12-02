// Hailstriker's Genesis targets an adjacent LOCATION. The Genesis picker used to be unit-only: its banner
// said "click a unit" and a click on a unit sent that unit's id, which the engine refuses ("Wrong target
// type."). The picker now follows the spec's kind — a location Genesis lights its legal squares, and a click
// on a unit chip or the site card there picks the LOCATION. A site Genesis (Sinterfee) likewise picks the
// site under a clicked unit.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { board, inject, usummon } from './domaudit'
import type { GameState } from '@sorcery/shared'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

// board(): player 0's Rustic Villages at (2,0) (2,1) (3,1) (1,1); player 1's at (2,3) (2,2) (3,2)
function openGenesis(name: string, setup?: (g: GameState) => void): GameHarness {
  const g = board()
  setup?.(g)
  inject(g, 0, name)
  const h = new GameHarness(g).mount(); active = h
  h.click(h.container.querySelector(`[data-card="${name}"]`)!)
  h.rerender()
  h.click(h.container.querySelector('[data-sq="2,1"]')!)
  h.rerender()
  return h
}

describe('Hailstriker: the Genesis picks a location', () => {
  it('the banner names the location pick and lights the adjacent squares', () => {
    const h = openGenesis('Hailstriker')
    const banner = h.container.querySelector('[data-modebanner="genesisTargets"]')
    expect(banner, 'genesis pick opened').not.toBeNull()
    expect(banner!.getAttribute('data-spec-what')).toBe('square')
    expect(banner!.textContent).toMatch(/adjacent location/)
    expect(banner!.textContent).not.toMatch(/click a unit/)
    expect(h.container.querySelector('[data-sq="2,2"]')?.getAttribute('data-hl'), 'adjacent location lit').toBe('hl-place')
    expect(h.container.querySelector('[data-sq="2,3"]')?.getAttribute('data-hl') ?? null, 'a far location is not').toBeNull()
  })

  it('clicking a unit at the location targets the location (no wrong-target-type rejection)', () => {
    let foe = ''
    const h = openGenesis('Hailstriker', (g) => { foe = usummon(g, 1, 'Stygian Archers', 2, 2) })
    h.click(h.container.querySelector(`[data-unit="${foe}"]`)!)
    h.rerender()
    expect(h.drifts, 'the engine accepted the pick').toEqual([])
    expect(Object.values(h.state.units).some((u) => u.name === 'Hailstriker'), 'Hailstriker was cast').toBe(true)
    expect(h.state.units[foe].damage, 'the hail struck the location').toBe(1)
  })

  it('clicking the site card at the location targets the location', () => {
    let foe = ''
    const h = openGenesis('Hailstriker', (g) => { foe = usummon(g, 1, 'Stygian Archers', 2, 2) })
    const site = Object.values(h.state.sites).find((s) => s.x === 2 && s.y === 2)!
    h.click(h.container.querySelector(`[data-site="${site.id}"]`)!)
    h.rerender()
    expect(h.drifts).toEqual([])
    expect(h.state.units[foe].damage).toBe(1)
  })

  it('skip casts Hailstriker without a target', () => {
    const h = openGenesis('Hailstriker')
    h.click(h.container.querySelector('[data-modebanner="genesisTargets"] [data-skip="1"]')!)
    h.rerender()
    expect(h.drifts).toEqual([])
    expect(Object.values(h.state.units).some((u) => u.name === 'Hailstriker')).toBe(true)
  })
})

describe('Sinterfee: a site Genesis picks the site under a clicked unit', () => {
  it('clicking a unit on the adjacent site targets that site', () => {
    let foe = ''
    let siteId = ''
    const h = openGenesis('Sinterfee', (g) => {
      foe = usummon(g, 1, 'Stygian Archers', 2, 2)
      // the scaffold mints `fz…` site ids; a real site id (`s<n>`) is what the wire parses as a site ref
      const old = Object.values(g.sites).find((s) => s.x === 2 && s.y === 2)!
      siteId = `s${g.nextId++}`
      delete g.sites[old.id]
      g.sites[siteId] = { ...old, id: siteId }
    })
    expect(h.container.querySelector('[data-modebanner="genesisTargets"]')?.getAttribute('data-spec-what')).toBe('site')
    h.click(h.container.querySelector(`[data-unit="${foe}"]`)!)
    h.rerender()
    expect(h.drifts).toEqual([])
    const sinterfee = Object.values(h.state.units).find((u) => u.name === 'Sinterfee')
    expect(sinterfee, 'Sinterfee was cast').toBeDefined()
    expect(`s${sinterfee!.counters?.sinterfeeSite}`, 'the site beneath was chosen').toBe(siteId)
  })
})
