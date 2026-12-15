import { registerScript } from '../registry'
import { pushLog, scheduleNextTurnStart } from '../../../engine/effects'
import { effKeywords, searchLimit } from '../../../engine/statics'
import { shuffleDeck } from '../../../engine/knowledge'

// 'An allied Spellcaster falls asleep and is disabled until hurt. At the start
//  of your next turn, if it's still asleep, you may wake it up to search your
//  spellbook for a card and put it into your hand. Shuffle if needed.'
// The wake-up is a delayed trigger of the spell (scheduleNextTurnStart), so it comes whether or not the card
// is still in the cemetery: a banished card, a Deathspeaker copy or a borrowed cast wakes its dreamer too.
registerScript('Dream-Quest', {
  targets: [{
    // any allied Spellcaster unit — your Avatar is a legal target (FAQ), it just can't be disabled
    what: 'unit', count: 1, targeted: false, owner: 'ally', label: 'an allied Spellcaster',
    filter: (state, unit) => effKeywords(state, unit).spellcaster === true,
  }],
  onCast: (ctx) => {
    const t = ctx.targets[0]
    if (!t || !('unit' in t)) return
    const u = ctx.state.units[t.unit]
    if (!u) return
    // FAQ: "Your avatar can't be disabled … If you cast this on your Avatar, it will have no effect."
    if (u.isAvatar) return ctx.log(`${u.name} can't be put to sleep — nothing happens.`)
    u.disabled = true
    u.counters = { ...u.counters, asleep: 1 }
    scheduleNextTurnStart(ctx.state, ctx.controller, 'Dream-Quest', { unitId: u.id })
    pushLog(ctx.state, ctx.controller, `${u.name} drifts into the Dreamlands…`)
  },
  delayedStart: (ctx, data) => {
    const dreamer = ctx.state.units[data.unitId as string]
    if (!dreamer || !dreamer.counters?.asleep) return
    ctx.ask({ kind: 'yesNo', title: `Wake ${dreamer.name} to claim the dream's prize?` }, 'wake', { unitId: dreamer.id })
  },
  conts: {
    wake: (ctx, c, yes) => {
      const dreamer = ctx.state.units[c.unitId as string]
      if (!yes || !dreamer) return
      dreamer.disabled = undefined
      if (dreamer.counters) delete dreamer.counters.asleep
      const p = ctx.state.players[ctx.controller]
      if (!p.spellbook.length) return
      const window = searchLimit(ctx.state, ctx.controller)
      const pool = window === Infinity ? p.spellbook : p.spellbook.slice(0, window)
      ctx.ask(
        { kind: 'chooseCards', title: 'The dream reveals your spellbook — take which card?', data: { cards: pool.map((id) => ctx.state.cards[id].name), pick: 1, upTo: false } },
        'prize',
      )
    },
    prize: (ctx, _c, choice) => {
      const idx = Array.isArray(choice) ? choice[0] : choice
      const p = ctx.state.players[ctx.controller]
      const window = searchLimit(ctx.state, ctx.controller)
      const max = window === Infinity ? p.spellbook.length : Math.min(window, p.spellbook.length)
      if (typeof idx !== 'number' || idx < 0 || idx >= max) return
      const [id] = p.spellbook.splice(idx, 1)
      p.hand.push(id)
      shuffleDeck(ctx.state, p.id, 'spellbook')
      pushLog(ctx.state, ctx.controller, `${ctx.state.cards[id].name} is carried back from the dream.`)
    },
  },
})
