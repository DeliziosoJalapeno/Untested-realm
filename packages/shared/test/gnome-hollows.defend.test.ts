// Gnome Hollows: "Units with 3 or more power can't enter this site." A defender has to MOVE to the attack,
// so a strong unit next door can't come in to defend the Hollows (or a unit on it) — only one already
// standing there, or a weak enough one, may.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite } from './helpers'
import { applyAction } from '../src'

const defendPrompt = (g: any) => g.prompts.find((p: any) => p.kind === 'defend')

describe('Gnome Hollows keeps strong defenders out', () => {
  function setup() {
    const g: any = newGame(); keepBoth(g)
    placeSite(g, 1, 'Gnome Hollows', 2, 2)
    placeSite(g, 1, 'Spire', 3, 2)
    placeSite(g, 0, 'Spire', 2, 1)
    const atk = summonCard(g, 0, 'Foot Soldier', 2, 1); atk.enteredTurn = -5
    const heavy = summonCard(g, 1, 'Cave Trolls', 3, 2); heavy.enteredTurn = -5
    const light = summonCard(g, 1, 'Foot Soldier', 3, 2); light.enteredTurn = -5
    return { g, atk, heavy, light }
  }

  it('attacking the site: the 3-power unit next door is not offered as a defender', () => {
    const { g, atk, heavy, light } = setup()
    const site: any = Object.values(g.sites).find((s: any) => s.name === 'Gnome Hollows')
    const res = applyAction(g, 0, { t: 'moveAttack', unitId: atk.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } })
    expect(res.ok).toBe(true)
    const p = defendPrompt(g)
    expect(p, 'a defend window opened (the light unit can come)').toBeTruthy()
    expect(p.data.candidates).not.toContain(heavy.id)
    expect(p.data.candidates).toContain(light.id)
  })
})

describe('Gnome Hollows: a strong rider can\'t be carried in to defend', () => {
  it('a 3-power rider on a weak mount is not offered, and does not end up defending', async () => {
    const { act, answer } = await import('./helpers')
    const g: any = newGame(); keepBoth(g)
    const site = placeSite(g, 1, 'Gnome Hollows', 2, 2)
    placeSite(g, 1, 'Spire', 2, 3)
    placeSite(g, 0, 'Spire', 2, 1)
    const atk = summonCard(g, 0, 'Foot Soldier', 2, 1); atk.enteredTurn = -5
    const mount = summonCard(g, 1, 'Fine Courser', 2, 3); mount.enteredTurn = -5
    const rider = summonCard(g, 1, 'Cave Trolls', 2, 3); rider.enteredTurn = -5
    mount.carryingUnits = [rider.id]; rider.carriedBy = mount.id
    act(g, 0, { t: 'moveAttack', unitId: atk.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } })
    const p = defendPrompt(g)
    expect(p.data.candidates, 'the mount itself may come').toContain(mount.id)
    expect(p.data.candidates, 'its 3-power rider is not offered').not.toContain(rider.id)
    answer(g, [mount.id])
    const r = g.units[rider.id]
    expect([r.x, r.y], 'the rider stays outside').toEqual([2, 3])
    expect(r.tapped, 'and does not defend').toBe(false)
  })
})

describe('Gnome Hollows: Protected from sites lets a strong unit in, and the log says why', () => {
  it('a 4-power defender next to Highgate Guide may defend the Hollows; the log names the Guide', () => {
    const g: any = newGame(); keepBoth(g)
    const site = placeSite(g, 1, 'Gnome Hollows', 2, 2)
    placeSite(g, 1, 'Spire', 2, 3); placeSite(g, 1, 'Spire', 1, 3)
    placeSite(g, 0, 'Spire', 2, 1)
    const atk = summonCard(g, 0, 'Foot Soldier', 2, 1); atk.enteredTurn = -5
    const paladins = summonCard(g, 1, 'Paladins of Bazia', 2, 3); paladins.enteredTurn = -5
    const guide = summonCard(g, 1, 'Highgate Guide', 1, 3); guide.enteredTurn = -5
    applyAction(g, 0, { t: 'moveAttack', unitId: atk.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } })
    const p = defendPrompt(g)
    expect(p.data.candidates, 'protected from sites, the Paladins may come').toContain(paladins.id)
    applyAction(g, 1, { t: 'prompt', promptId: p.id, choice: [paladins.id] })
    const msgs = g.log.map((l: any) => l.msg)
    expect(msgs).toContain('Paladins of Bazia ignores Gnome Hollows: it is Protected from sites by Highgate Guide.')
  })

  it('without the Guide the Paladins are not offered, and no note is logged for an allowed entry', () => {
    const g: any = newGame(); keepBoth(g)
    const site = placeSite(g, 1, 'Gnome Hollows', 2, 2)
    placeSite(g, 1, 'Spire', 2, 3); placeSite(g, 0, 'Spire', 2, 1)
    const atk = summonCard(g, 0, 'Foot Soldier', 2, 1); atk.enteredTurn = -5
    const paladins = summonCard(g, 1, 'Paladins of Bazia', 2, 3); paladins.enteredTurn = -5
    applyAction(g, 0, { t: 'moveAttack', unitId: atk.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } })
    expect(defendPrompt(g)?.data.candidates ?? []).not.toContain(paladins.id)
    expect(g.log.some((l: any) => /ignores/.test(l.msg))).toBe(false)
  })
})
