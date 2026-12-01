import { registerScript, type EffectAPI } from '../registry'
import { getCard } from '../../db'
import { effectCastSpell, casterCandidatesFor, canPayForCopy } from '../../../engine/casting'
import { zoneAccessToll } from '../../../engine/statics'
import { pushLog, bumpManaSpent } from '../../../engine/effects'

// 'Banish three magic spells in your cemetery → Cast a copy of one of them.'
// (Archimago: the copy is a normal cast — it still pays its mana cost and meets thresholds, per FAQ)
registerScript('Archimago', {
  abilities: [{
    key: 'echo',
    label: 'Banish 3 dead magics → recast one',
    cost: {},
    effect: (ctx) => {
      const p = ctx.state.players[ctx.controller]
      const magics = p.cemetery.filter((id) => getCard(ctx.state.cards[id].name).type === 'Magic')
      if (magics.length < 3) return ctx.log('You need three magic spells in your cemetery.')
      // Bureau of Occult Control tolls (2) for reaching into the cemetery — gate early so a player who
      // can't pay it doesn't bother picking (the toll itself is charged at the commit, in pickBanish).
      const toll = zoneAccessToll(ctx.state)
      if (p.mana < toll) return ctx.log(`The Bureau of Occult Control demands (${toll}) for cemetery access.`)
      // The copy pays its cost and meets its thresholds (FAQ), so only a magic you could pay for now (after
      // the toll) can be echoed. Offering the rest banished three cards for a copy that then fizzled.
      const castable = magics.filter((id) => canPayForCopy(ctx.state, ctx.controller, ctx.state.cards[id].name, toll).ok)
      if (!castable.length) {
        const why = canPayForCopy(ctx.state, ctx.controller, ctx.state.cards[magics[0]].name, toll).reason
        return ctx.log(`None of the magics in your cemetery can be cast now, so nothing is banished (${why})`)
      }
      // WHICH magic to echo is the player's choice (a specific card, so duplicates are unambiguous).
      // upTo:true → a "Take none" button lets you cancel the ability (cost is free, nothing committed).
      ctx.ask(
        { kind: 'chooseCards', title: `Echo which dead magic? (you pay its cost to cast the copy)${leftOut(ctx, magics, castable, toll)}`, data: { cards: castable.map((id) => ctx.state.cards[id].name), pick: 1, upTo: true, skipLabel: '✕ Cancel' } },
        'pickEcho',
        { magics, castable },
      )
    },
  }],
  conts: {
    pickEcho: (ctx, c, choice) => {
      const magics = c.magics as string[]
      const offered = (c.castable as string[] | undefined) ?? magics // the echo choices (castable ones)
      const idx = Array.isArray(choice) ? choice[0] : choice
      if (typeof idx !== 'number' || !offered[idx]) return
      const echoId = offered[idx]
      const rest = magics.filter((id) => id !== echoId)
      // …and so are the TWO OTHER magics burned alongside it (was an arbitrary "first three").
      // upTo:true → "Take none" cancels (the cont below aborts unless exactly two are chosen).
      ctx.ask(
        { kind: 'chooseCards', title: 'Banish which TWO more magics alongside it?', data: { cards: rest.map((id) => ctx.state.cards[id].name), pick: 2, upTo: true, skipLabel: '✕ Cancel' } },
        'pickBanish',
        { echoId, rest },
      )
    },
    pickBanish: (ctx, c, choice) => {
      const p = ctx.state.players[ctx.controller]
      const echoId = c.echoId as string
      const rest = c.rest as string[]
      const idxs = (Array.isArray(choice) ? choice : [choice]).filter((i) => typeof i === 'number') as number[]
      const others = idxs.map((i) => rest[i]).filter(Boolean)
      if (others.length < 2 || !ctx.state.cards[echoId]) return
      // Bureau of Occult Control toll (2) for the cemetery access — paid now, at the commit
      const toll = zoneAccessToll(ctx.state)
      if (p.mana < toll) return pushLog(ctx.state, ctx.controller, `The Bureau of Occult Control demands (${toll}) for cemetery access.`)
      const echoName = ctx.state.cards[echoId].name
      // last check before anything is banished: the copy can still be paid for (mana may have changed)
      const can = canPayForCopy(ctx.state, ctx.controller, echoName, toll)
      if (!can.ok) return pushLog(ctx.state, ctx.controller, `Archimago can't echo ${echoName}, so nothing is banished: ${can.reason}`)
      for (const id of [echoId, ...others]) { // banish all three (the echoed one + the two chosen)
        p.cemetery = p.cemetery.filter((x) => x !== id)
        if (!p.banished.includes(id)) p.banished.push(id)
      }
      if (toll) { p.mana -= toll; bumpManaSpent(ctx.state, ctx.controller, toll) }
      // "Cast a copy" — CAST it for real now (prompting for its targets); the copy MUST still pay its
      // mana cost and meet its elemental thresholds (FAQ), so free:false. It is a COPY, i.e. a token
      // (tokenCopy) — it VANISHES when it resolves and must NEVER land in the cemetery (FAQ: "no way
      // back" — the copy leaves no card behind, so you can't re-echo it into an infinite loop).
      pushLog(ctx.state, ctx.controller, `Archimago echoes ${echoName}.`)
      // FAQ: "any of your spellcasters can cast the copied spell." WHENEVER you have more than one
      // legal spellcaster, let the player pick — not just for position-based spells: WHO casts can
      // matter for any spell ("whenever you cast" triggers, Sturmgeist, Enchantress, caster element…).
      // Only skip the prompt when there's a single legal caster (nothing to choose).
      const casters = casterCandidatesFor(ctx.state, ctx.controller, echoName)
      if (casters.length > 1) {
        ctx.ask(
          { kind: 'chooseTargets', title: `Which spellcaster casts ${echoName}?`, data: { candidates: casters, count: 1, kind: 'unit' } },
          'pickCaster',
          { echoName },
        )
        return
      }
      effectCastSpell(ctx.state, ctx.controller, echoName, { free: false, tokenCopy: true, caster: casters[0] })
    },
    pickCaster: (ctx, c, choice) => {
      const echoName = c.echoName as string
      const id = Array.isArray(choice) ? choice[0] : choice
      effectCastSpell(ctx.state, ctx.controller, echoName, { free: false, tokenCopy: true, caster: typeof id === 'string' ? id : undefined })
    },
  },
})

/** " Not now: Research (needs …)" for the magics left out of the echo choice because the copy can't be paid for */
function leftOut(ctx: EffectAPI, magics: string[], castable: string[], toll: number): string {
  const names = [...new Set(magics.filter((id) => !castable.includes(id)).map((id) => ctx.state.cards[id].name))]
  if (!names.length) return ''
  const why = canPayForCopy(ctx.state, ctx.controller, names[0], toll).reason ?? ''
  return ` Not now: ${names.join(', ')}${why ? ` (${why.replace(/\.$/, '')})` : ''}.`
}
