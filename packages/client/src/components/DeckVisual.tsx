// The deck laid out as cards (deck builder, "My deck" view): the avatar, then the spellbook, the atlas
// and the collection as rows of card images, each with its number of copies and − / + under it. A card can
// be dragged between the main deck and the collection. The list beside it stays; this is the same deck,
// seen and edited as cards.
import { useMemo, useState } from 'react'
import { MIN_ATLAS, MIN_SPELLBOOK, findCard, printingsFor, type DeckList } from '@sorcery/shared'
import CardImg from './CardImg'

export type DeckZone = 'spellbook' | 'atlas' | 'collection'
type Grouping = 'type' | 'cost'
type Entry = { name: string; copies: number }

const TYPE_ORDER = ['Minion', 'Magic', 'Aura', 'Artifact', 'Site', 'Avatar']
const TYPE_LABEL: Record<string, string> = { Minion: 'Minions', Magic: 'Magics', Aura: 'Auras', Artifact: 'Artifacts', Site: 'Sites', Avatar: 'Avatars' }
const costOf = (name: string): number => findCard(name)?.cost ?? 0
const byCostThenName = (a: Entry, b: Entry) => costOf(a.name) - costOf(b.name) || a.name.localeCompare(b.name)
const copiesIn = (es: Entry[]) => es.reduce((n, e) => n + e.copies, 0)

/** split a pile into titled rows: by card type, or by mana cost (sites, which have none, last) */
function groups(pile: Record<string, number>, how: Grouping): { title: string; cards: Entry[] }[] {
  const entries: Entry[] = Object.entries(pile).filter(([, c]) => c > 0).map(([name, copies]) => ({ name, copies }))
  const out = new Map<string, Entry[]>()
  const put = (k: string, e: Entry) => { if (!out.has(k)) out.set(k, []); out.get(k)!.push(e) }
  if (how === 'type') {
    for (const e of entries) put(findCard(e.name)?.type ?? 'Other', e)
    const order = (t: string) => { const i = TYPE_ORDER.indexOf(t); return i < 0 ? 99 : i }
    return [...out.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([t, cards]) => ({ title: TYPE_LABEL[t] ?? t, cards: cards.sort(byCostThenName) }))
  }
  for (const e of entries) {
    const def = findCard(e.name)
    put(def?.cost == null ? 'No cost' : def.cost >= 6 ? 'Cost 6+' : `Cost ${def.cost}`, e)
  }
  const rank = (t: string) => (t === 'No cost' ? 99 : t === 'Cost 6+' ? 6 : Number(t.slice(5)))
  return [...out.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([title, cards]) => ({ title, cards: cards.sort((a, b) => a.name.localeCompare(b.name)) }))
}

export interface DeckVisualProps {
  deck: DeckList
  /** a Magician-style avatar keeps its sites in the spellbook and has no atlas */
  sitesInSpellbook: boolean
  /** one more copy / one fewer of a card in a pile */
  onAdd: (zone: DeckZone, name: string) => void
  onRemove: (zone: DeckZone, name: string) => void
  /** move one copy between the main deck and the collection */
  onMove: (name: string, from: DeckZone, to: 'main' | 'collection') => void
  onHover: (name: string | null) => void
  /** open the art picker for a card */
  onArt: (name: string) => void
  /** go and pick cards (optionally only of one type: 'Avatar', 'Site', or 'Spell' for everything else) */
  onBrowse: (type?: string) => void
  /** cards another sleeved deck is using: name → where, shown as a 🧤 on the card */
  inUse?: (name: string) => string | null
  mobile?: boolean
  hovered?: string | null
}

export default function DeckVisual({ deck, sitesInSpellbook, onAdd, onRemove, onMove, onHover, onArt, onBrowse, inUse, mobile, hovered }: DeckVisualProps) {
  const [how, setHow] = useState<Grouping>('type')
  const [drag, setDrag] = useState<{ name: string; from: DeckZone } | null>(null)
  const [over, setOver] = useState<'main' | 'collection' | null>(null)
  const spellRows = useMemo(() => groups(deck.spellbook, how), [deck.spellbook, how])
  const atlasCards = useMemo(() => groups(deck.atlas, 'type').flatMap((g) => g.cards).sort((a, b) => a.name.localeCompare(b.name)), [deck.atlas])
  const collRows = useMemo(() => groups(deck.collection ?? {}, 'type'), [deck.collection])
  const spellCount = Object.values(deck.spellbook).reduce((a, b) => a + b, 0)
  const siteCount = Object.values(deck.atlas).reduce((a, b) => a + b, 0)
  const collCount = Object.values(deck.collection ?? {}).reduce((a, b) => a + b, 0)

  const card = (zone: DeckZone, e: Entry) => {
    const site = findCard(e.name)?.type === 'Site'
    const used = inUse?.(e.name) ?? null
    return (
      <div key={e.name} className={`dv-card${site ? ' site' : ''}${mobile && hovered === e.name ? ' picked' : ''}${drag?.name === e.name && drag.from === zone ? ' dragging' : ''}`}
        data-dv-card={e.name} data-dv-zone={zone}
        draggable={!mobile}
        onDragStart={(ev) => {
          ev.dataTransfer.effectAllowed = 'move'
          ev.dataTransfer.setData('text/plain', e.name)
          // after the browser has taken its picture of the card: redrawing during dragstart can cancel the drag
          window.setTimeout(() => setDrag({ name: e.name, from: zone }), 0)
        }}
        onDragEnd={() => { setDrag(null); setOver(null) }}
        onMouseEnter={() => onHover(e.name)} onMouseLeave={mobile ? undefined : () => onHover(null)}
        onClick={() => onHover(e.name)}>
        {/* the copies, fanned: one edge showing per extra copy */}
        <div className={`dv-stack n${Math.min(e.copies, 4)}`}>
          <CardImg name={e.name} className="dv-thumb" />
          {used && <span className="dv-used" title={`Also sleeved in: ${used}`}>🧤</span>}
        </div>
        <div className="dv-ctl" onClick={(ev) => ev.stopPropagation()}>
          <button type="button" data-dv-minus title={`Remove one ${e.name}`} aria-label={`Remove one ${e.name}`} onClick={() => onRemove(zone, e.name)}>−</button>
          <span className="dv-n" title={`${e.copies} cop${e.copies === 1 ? 'y' : 'ies'}`}>×{e.copies}</span>
          <button type="button" data-dv-plus title={`Add another ${e.name}`} aria-label={`Add another ${e.name}`} onClick={() => onAdd(zone, e.name)}>+</button>
          {printingsFor(e.name).length > 0 && (
            <button type="button" className={`dv-art${deck.art?.[e.name] ? ' on' : ''}`} title="Choose art" aria-label={`Choose art for ${e.name}`} onClick={() => onArt(e.name)}>🎨</button>
          )}
          <button type="button" className="dv-move" data-dv-move
            title={zone === 'collection' ? 'Move one copy into the main deck' : 'Move one copy to the collection'}
            aria-label={zone === 'collection' ? `Move one ${e.name} into the main deck` : `Move one ${e.name} to the collection`}
            onClick={() => onMove(e.name, zone, zone === 'collection' ? 'main' : 'collection')}>{zone === 'collection' ? '⬆' : '⬇'}</button>
        </div>
      </div>
    )
  }

  // dropping: a card dragged from the collection lands in the main deck, and the other way round
  const drop = (to: 'main' | 'collection') => ({
    onDragOver: (ev: React.DragEvent) => {
      if (!drag || (to === 'collection') === (drag.from === 'collection')) return
      ev.preventDefault()
      if (over !== to) setOver(to)
    },
    onDragLeave: (ev: React.DragEvent) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null) && over === to) setOver(null) },
    onDrop: (ev: React.DragEvent) => {
      ev.preventDefault()
      if (drag && (to === 'collection') !== (drag.from === 'collection')) onMove(drag.name, drag.from, to)
      setDrag(null); setOver(null)
    },
  })
  const empty = spellCount + siteCount + collCount === 0 && !deck.avatar

  return (
    <div className="dv" data-deck-visual>
      <div className="dv-bar">
        <span className="dv-totals">
          <b className={spellCount >= MIN_SPELLBOOK ? 'ok' : 'short'}>{spellCount}</b>/{MIN_SPELLBOOK} spellbook
          {!sitesInSpellbook && <> · <b className={siteCount >= MIN_ATLAS ? 'ok' : 'short'}>{siteCount}</b>/{MIN_ATLAS} atlas</>}
          {collCount > 0 && <> · {collCount} collection</>}
        </span>
        <span className="dv-group">
          Group spells by
          <button type="button" className={how === 'type' ? 'selected' : ''} onClick={() => setHow('type')}>type</button>
          <button type="button" className={how === 'cost' ? 'selected' : ''} onClick={() => setHow('cost')}>cost</button>
        </span>
      </div>

      {/* the other pile is usually off screen: while a card is held, a place to drop it stays in view */}
      {drag && (
        <div className={`dv-dropbar${over === (drag.from === 'collection' ? 'main' : 'collection') ? ' over' : ''}`} data-dv-dropbar {...drop(drag.from === 'collection' ? 'main' : 'collection')}>
          {drag.from === 'collection' ? `⬆ Drop here to move ${drag.name} into the main deck` : `⬇ Drop here to move ${drag.name} to the collection`}
        </div>
      )}

      {empty && (
        <div className="dv-empty">
          This deck has no cards yet. <button type="button" className="db-add" onClick={() => onBrowse('Avatar')}>Pick an avatar</button>
        </div>
      )}

      <div className={`dv-zone${over === 'main' ? ' over' : ''}`} data-dv-drop="main" {...drop('main')}>
        <section className="dv-sec dv-avatar">
          <h3>Avatar</h3>
          <div className="dv-row">
            {deck.avatar ? (
              <div className="dv-card avatar" data-dv-card={deck.avatar} data-dv-zone="avatar"
                onMouseEnter={() => onHover(deck.avatar)} onMouseLeave={mobile ? undefined : () => onHover(null)} onClick={() => onHover(deck.avatar)}>
                <div className="dv-stack n1"><CardImg name={deck.avatar} className="dv-thumb" /></div>
                <div className="dv-ctl" onClick={(ev) => ev.stopPropagation()}>
                  <button type="button" className="dv-wide" data-dv-avatar onClick={() => onBrowse('Avatar')}>Change</button>
                  {printingsFor(deck.avatar).length > 0 && (
                    <button type="button" className={`dv-art${deck.art?.[deck.avatar] ? ' on' : ''}`} title="Choose art" aria-label={`Choose art for ${deck.avatar}`} onClick={() => onArt(deck.avatar)}>🎨</button>
                  )}
                </div>
              </div>
            ) : (
              <button type="button" className="dv-slot" data-dv-avatar onClick={() => onBrowse('Avatar')}>＋<span>Pick an avatar</span></button>
            )}
          </div>
        </section>

        <section className="dv-sec">
          <h3>Spellbook <span className="dv-count">{spellCount}</span>{sitesInSpellbook && <span className="dv-note">sites included</span>}
            <button type="button" className="dv-addmore" data-dv-add="spellbook" onClick={() => onBrowse('Spell')}>＋ Add spells</button></h3>
          {spellRows.map((g) => (
            <div key={g.title} className="dv-group-row">
              <div className="dv-group-title">{g.title} <span className="dv-count">{copiesIn(g.cards)}</span></div>
              <div className="dv-row">{g.cards.map((e) => card('spellbook', e))}</div>
            </div>
          ))}
          {spellCount === 0 && <div className="dv-hint">No spells yet.</div>}
        </section>

        {!sitesInSpellbook && (
          <section className="dv-sec">
            <h3>Atlas <span className="dv-count">{siteCount}</span>
              <button type="button" className="dv-addmore" data-dv-add="atlas" onClick={() => onBrowse('Site')}>＋ Add sites</button></h3>
            <div className="dv-row">{atlasCards.map((e) => card('atlas', e))}</div>
            {siteCount === 0 && <div className="dv-hint">No sites yet.</div>}
          </section>
        )}
      </div>

      <div className={`dv-zone coll${over === 'collection' ? ' over' : ''}`} data-dv-drop="collection" {...drop('collection')}>
        <section className="dv-sec">
          <h3>Collection <span className="dv-count">{collCount}</span>
            <span className="dv-note">outside the deck, for spells that fetch “from your collection”{mobile ? '' : '. Drag a card here, or use ⬇'}</span></h3>
          {collRows.map((g) => (
            <div key={g.title} className="dv-group-row">
              <div className="dv-group-title">{g.title} <span className="dv-count">{copiesIn(g.cards)}</span></div>
              <div className="dv-row">{g.cards.map((e) => card('collection', e))}</div>
            </div>
          ))}
          {collCount === 0 && <div className="dv-hint">Nothing in the collection.</div>}
        </section>
      </div>
    </div>
  )
}
