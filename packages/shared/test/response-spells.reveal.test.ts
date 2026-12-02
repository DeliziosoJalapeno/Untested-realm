// Response spells cast from hand (Valor, Dodge Roll) are cast like any other magic: the log names
// them ("<player> casts Valor.") and they play the standard cast reveal — golden caster + spell name,
// the responding ally's site glowing.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, injectToHand, placeSite } from './helpers'
import { getScript, makeCtx, type GameState } from '../src'
import '../src/cards/scripts/index'

function setup(site: string) {
  const g = newGame() as GameState; keepBoth(g)
  placeSite(g, 0, site, 1, 1)
  placeSite(g, 0, site, 2, 1) // two of them: the threshold
  const ally = summonCard(g, 0, 'Bone Jumble', 1, 1)
  return { g, ally }
}

function expectCastReveal(g: GameState, name: string, at: { x: number; y: number }, seqBefore: number) {
  expect(g.log.some((l) => l.msg === `${g.players[0].name} casts ${name}.`), 'logged by name').toBe(true)
  const rev = g.flow!.areaReveal
  expect(rev.name).toBe(name)
  expect(rev.spell, 'a spell reveal').toBe(true)
  expect(rev.casterId).toBe(g.players[0].avatarUnitId)
  expect(rev.redSites).toContainEqual(at)
  expect(rev.seq, 'the reveal fires').toBeGreaterThan(seqBefore)
  expect(rev.open, 'the interrupted battle does not write into it').toBe(false)
}

describe('response spells show the cast reveal and log by name', () => {
  it('Valor', () => {
    const { g, ally } = setup('Bedrock')
    const id = injectToHand(g, 0, 'Valor')
    const seq = g.flow?.areaReveal?.seq ?? 0
    getScript('Valor')!.conts!.valor(makeCtx(g, id, 0, []), { defenderId: ally.id }, true)
    expect(g.players[0].cemetery).toContain(id)
    expectCastReveal(g, 'Valor', { x: 1, y: 1 }, seq)
  })

  it('Dodge Roll', () => {
    const { g, ally } = setup('Autumn River')
    const id = injectToHand(g, 0, 'Dodge Roll')
    const seq = g.flow?.areaReveal?.seq ?? 0
    getScript('Dodge Roll')!.conts!.roll(makeCtx(g, id, 0, []), { targetId: ally.id }, true)
    expect(g.players[0].cemetery).toContain(id)
    expectCastReveal(g, 'Dodge Roll', { x: 1, y: 1 }, seq)
  })

  it('declining casts nothing and logs nothing', () => {
    const { g, ally } = setup('Bedrock')
    const id = injectToHand(g, 0, 'Valor')
    getScript('Valor')!.conts!.valor(makeCtx(g, id, 0, []), { defenderId: ally.id }, false)
    expect(g.players[0].hand).toContain(id)
    expect(g.log.some((l) => l.msg.includes('casts Valor'))).toBe(false)
  })
})
