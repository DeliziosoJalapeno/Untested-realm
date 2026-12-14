import { useEffect, useMemo, useState } from 'react'
import {
  MIN_ATLAS,
  MIN_SPELLBOOK,
  cardTags,
  deckToText,
  findCard,
  getScript,
  parseDeckText,
  printingsFor,
  validateDeck,
  applyPackage,
  type CardDef,
  type CardPackage,
  type DeckList,
} from '@sorcery/shared'
import { loadDecks, saveDeck, deleteDeckById, newDeckId } from '../App'
import { loadCollection, ownedCopies } from '../collection'
import { ArtProvider, artCtxFromMap } from '../art'
import { useMobileMode } from '../mobile'
import CardImg, { CardHover } from './CardImg'
import DeckStats from './DeckStats'
import PackagePicker from './PackagePicker'
import CardSearch from './CardSearch'
import DeckVisual, { type DeckZone } from './DeckVisual'
import { cardsInSleeved, describeInUse, loadSleeved, setSleeved, subscribeSleeved } from '../paperDecks'

// Roles shown in the deck-analysis coverage readout (label → tag). No warnings —
// a 0 just reads as 0, since Sorcery decks legitimately skip whole categories.
const ANALYSIS_ROLES: [string, string][] = [
  ['Removal', 'removal'], ['Kill', 'kill'], ['Damage', 'damage'], ['Card draw', 'draw'],
  ['Ramp', 'ramp'], ['Summon', 'summon'], ['Buff', 'buff'], ['Movement', 'movement_fx'],
  ['Lifegain', 'lifegain'], ['Protection', 'protection'], ['Disruption', 'disruption'], ['Tutor', 'tutor'],
]

function emptyDeck(): DeckList {
  return { id: newDeckId(), name: 'New deck', avatar: '', spellbook: {}, atlas: {} }
}

/** Re-bucket every card into the zone required by the deck's avatar. Normally
 *  sites live in the atlas; a Magician-style avatar (sitesInSpellbook) has NO
 *  atlas and keeps its sites in the spellbook. Called whenever the avatar
 *  changes so an existing site pile moves to the right place automatically. */
function normalizeZones(deck: DeckList): DeckList {
  const sib = !!getScript(deck.avatar)?.sitesInSpellbook
  const all: Record<string, number> = {}
  for (const [n, c] of [...Object.entries(deck.spellbook), ...Object.entries(deck.atlas)]) all[n] = (all[n] ?? 0) + c
  const d = { ...deck, spellbook: {} as Record<string, number>, atlas: {} as Record<string, number> }
  for (const [n, c] of Object.entries(all)) {
    const isSite = findCard(n)?.type === 'Site'
    if (isSite && !sib) d.atlas[n] = c
    else d.spellbook[n] = c
  }
  return d
}

export default function DeckBuilder({ onBack }: { onBack: () => void }) {
  const { mobile } = useMobileMode() // no hover on touch → tap INSPECTS a card (panel), Add is explicit
  const [decks, setDecks] = useState<DeckList[]>(loadDecks())
  const [current, setCurrent] = useState<DeckList>(decks[0] ?? emptyDeck())
  const [collectionMode, setCollectionMode] = useState(false)
  const collection = useMemo(() => loadCollection(), [collectionMode])
  const [hover, setHover] = useState<string | null>(null)
  // alternative-art picker: the card name whose printings are being chosen (null = closed)
  const [artPick, setArtPick] = useState<string | null>(null)
  // set/clear a card's chosen art (slug); null → revert to the default printing (no override)
  function setArt(name: string, slug: string | null) {
    const art = { ...(current.art ?? {}) }
    if (slug) art[name] = slug
    else delete art[name]
    setCurrent({ ...current, art: Object.keys(art).length ? art : undefined })
  }
  // which pile a clicked card joins (and which the right panel shows): the main
  // deck (spellbook/atlas) or the deck's COLLECTION — the sideboard that "from
  // your collection" spells (Silver Bullet, Toolbox, Molten Maar…) fetch from.
  const [rightView, setRightView] = useState<'deck' | 'collection'>('deck')
  // the big area: the deck laid out as cards, or the card pool to add from. A deck with nothing in it
  // opens on the pool. `browse` is the type the pool was last opened on (its key remounts the search).
  const [leftView, setLeftView] = useState<'deck' | 'cards'>(() => {
    const d = decks[0]
    return d && (d.avatar || Object.keys(d.spellbook).length || Object.keys(d.atlas).length) ? 'deck' : 'cards'
  })
  const [browse, setBrowse] = useState<{ type: string; n: number }>({ type: '', n: 0 })
  function browseCards(type?: string) {
    setRightView('deck') // what is picked there joins the main deck
    if (type !== undefined) setBrowse((b) => ({ type, n: b.n + 1 }))
    setLeftView('cards')
  }
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [importUrl, setImportUrl] = useState('')
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<string | null>(null)
  // 🔗 Add from sorcerytcg.com: paste a link, see the deck, name it, then add it to your decks
  const [showLink, setShowLink] = useState(false)
  // 📦 Packages: the panel, and the deck as it was before the last package was added (for Undo)
  const [showPackages, setShowPackages] = useState(false)
  const [pkgUndo, setPkgUndo] = useState<{ before: DeckList; name: string; added: number } | null>(null)
  // switching to another deck drops the Undo, so it can't put the wrong deck back
  useEffect(() => { setPkgUndo((u) => (u && u.before.id === current.id ? u : null)) }, [current.id])
  const [linkPreview, setLinkPreview] = useState<{ deck: DeckList; name: string } | null>(null)

  // Import a deck-list URL. `keepId` set → SYNC an existing deck in place (same id + your local name),
  // saved at once. Omitted → a fresh import: the deck is fetched and PREVIEWED (avatar, counts, problems)
  // with a name box prefilled from the source, and only saved when you press "Add to my decks". Either
  // way we stamp `source` so the deck stays linked for future syncs.
  async function importFromUrl(url: string, keepId?: string) {
    if (!url.trim() || importing) return
    setImporting(true)
    setImportMsg(null)
    try {
      const res = await fetch(`/import-deck?url=${encodeURIComponent(url.trim())}`)
      const body = await res.json()
      if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`)
      const deck = normalizeZones({
        ...(body.deck as DeckList),
        id: keepId ?? newDeckId(), // sync → same deck; fresh import → new id. Bucket sites per avatar rule.
        source: url.trim(), // remember where it came from → enables Sync
        ...(keepId ? { name: current.name, fromCollection: current.fromCollection, art: current.art } : {}), // sync keeps your local name/art/mode
      })
      if (!keepId) { setLinkPreview({ deck, name: deck.name }); return } // name it first (addPreviewed)
      const saved = saveDeck(deck) // a sync persists immediately (local + account)
      setCurrent(structuredClone(saved))
      setDecks(loadDecks())
      const nSpell = Object.values(deck.spellbook).reduce((a, b) => a + b, 0)
      const nSite = Object.values(deck.atlas).reduce((a, b) => a + b, 0)
      const nCol = Object.values(deck.collection ?? {}).reduce((a, b) => a + b, 0)
      setImportMsg(`${keepId ? 'Synced' : 'Imported'} "${saved.name}" — ${nSpell} spells, ${nSite} sites${nCol ? `, ${nCol} in collection` : ''}.`)
      if (!keepId) setImportUrl('')
    } catch (e: any) {
      setImportMsg(`✗ ${e?.message ?? e}`)
    } finally {
      setImporting(false)
    }
  }
  const importDeckFromLink = () => importFromUrl(importUrl)
  /** save the previewed deck under the chosen name and open it */
  function addPreviewed() {
    if (!linkPreview) return
    const name = linkPreview.name.trim() || linkPreview.deck.name
    const saved = saveDeck({ ...linkPreview.deck, name })
    setCurrent(structuredClone(saved))
    setDecks(loadDecks())
    const n = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0)
    setImportMsg(`Added "${saved.name}" to your decks: ${n(saved.spellbook)} spells, ${n(saved.atlas)} sites${n(saved.collection) ? `, ${n(saved.collection)} in collection` : ''}.`)
    setLinkPreview(null)
    setImportUrl('')
  }
  const previewProblems = useMemo(() => (linkPreview ? validateDeck(linkPreview.deck).filter((p) => p.level === 'error') : []), [linkPreview])
  const nameTaken = !!linkPreview && decks.some((d) => d.name.trim().toLowerCase() === (linkPreview.name.trim() || linkPreview.deck.name).toLowerCase())
  // Re-import the current deck from its source URL, matching upstream (sorcerytcg.com) changes in place.
  const syncDeck = () => { if (current.source && current.id) void importFromUrl(current.source, current.id) }

  const problems = useMemo(() => {
    const base = validateDeck(current)
    if (collectionMode) {
      const piles = [...Object.entries(current.spellbook), ...Object.entries(current.atlas), ...Object.entries(current.collection ?? {})]
      for (const [name, copies] of piles) {
        const owned = ownedCopies(collection, name)
        if (copies > owned) base.push({ level: 'error', msg: `${name}: you own only ${owned} cop${owned === 1 ? 'y' : 'ies'}` })
      }
    }
    return base
  }, [current, collectionMode, collection])
  // 🧤 decks built in paper (paperDecks.ts): is this one, and which of its cards are in the others
  const [sleevedRev, setSleevedRev] = useState(0)
  useEffect(() => subscribeSleeved(() => setSleevedRev((r) => r + 1)), [])
  const isSleeved = useMemo(() => loadSleeved().has(current.name), [current.name, sleevedRev])
  const inUse = useMemo(() => cardsInSleeved(decks, current.name), [decks, current.name, sleevedRev])
  const sharedCount = useMemo(() => {
    let n = 0
    for (const pile of [current.spellbook, current.atlas, current.collection ?? {}]) for (const name of Object.keys(pile)) if (inUse.has(name)) n++
    return n
  }, [current, inUse])
  /** the "in Cold Snap ×2" tag on a deck row, when another sleeved deck uses that card */
  const usedTag = (name: string) => {
    const uses = inUse.get(name)
    if (!uses) return null
    return <span className="db-inuse" title={`Also sleeved in: ${describeInUse(uses)}`}>🧤 {describeInUse(uses)}</span>
  }
  const spellCount = Object.values(current.spellbook).reduce((a, b) => a + b, 0)
  const siteCount = Object.values(current.atlas).reduce((a, b) => a + b, 0)
  const collCount = Object.values(current.collection ?? {}).reduce((a, b) => a + b, 0)

  // Magician-style avatars keep their sites in the spellbook and run an empty atlas.
  const sitesInSpellbook = !!getScript(current.avatar)?.sitesInSpellbook

  function addCard(c: CardDef) {
    const next = structuredClone(current)
    // Collection tab: ANY card — including Avatars — joins the deck's collection.
    if (rightView === 'collection') {
      next.collection = { ...(next.collection ?? {}) }
      next.collection[c.name] = (next.collection[c.name] ?? 0) + 1
      setCurrent(next)
      return
    }
    // Main deck tab: an Avatar fills the avatar slot; everything else joins its pile.
    if (c.type === 'Avatar') {
      next.avatar = c.name
      // moving to/from a Magician-style avatar re-buckets the existing site pile
      setCurrent(normalizeZones(next))
      if (browse.type === 'Avatar' && !mobile) setLeftView('deck') // came to change the avatar: back to the deck
      return
    }
    if (c.type === 'Site' && !sitesInSpellbook) next.atlas[c.name] = (next.atlas[c.name] ?? 0) + 1
    else next.spellbook[c.name] = (next.spellbook[c.name] ?? 0) + 1
    setCurrent(next)
  }

  function addPackage(pkg: CardPackage) {
    const next = applyPackage(current, pkg)
    const total = (d: DeckList) => [d.spellbook, d.atlas, d.collection ?? {}].reduce((n, r) => n + Object.values(r).reduce((a, b) => a + b, 0), 0)
    setPkgUndo({ before: current, name: pkg.name, added: total(next) - total(current) })
    setCurrent(next)
  }

  /** one more copy of a card already in a pile (the + under a card in the visual deck) */
  function addTo(zone: DeckZone, name: string) {
    const next = structuredClone(current)
    const pile = zone === 'collection' ? (next.collection = { ...(next.collection ?? {}) }) : next[zone]
    pile[name] = (pile[name] ?? 0) + 1
    setCurrent(next)
  }

  /** move one copy between the main deck and the collection (dragged, or the ⬇ / ⬆ under a card) */
  function moveCard(name: string, from: DeckZone, to: 'main' | 'collection') {
    const def = findCard(name)
    if ((to === 'collection') === (from === 'collection')) return
    if (to === 'main' && def?.type === 'Avatar') return // the avatar slot is changed with "Change", not by a move
    const next = structuredClone(current)
    const src = from === 'collection' ? (next.collection = { ...(next.collection ?? {}) }) : next[from]
    if (!src[name]) return
    if (--src[name] <= 0) delete src[name]
    if (to === 'collection') {
      next.collection = { ...(next.collection ?? {}) }
      next.collection[name] = (next.collection[name] ?? 0) + 1
    } else {
      const zone = def?.type === 'Site' && !sitesInSpellbook ? 'atlas' : 'spellbook'
      next[zone][name] = (next[zone][name] ?? 0) + 1
    }
    setCurrent(next)
  }

  function removeCard(zone: 'spellbook' | 'atlas' | 'collection', name: string) {
    const next = structuredClone(current)
    const pile = zone === 'collection' ? (next.collection = { ...(next.collection ?? {}) }) : next[zone]
    pile[name] = (pile[name] ?? 1) - 1
    if (pile[name] <= 0) delete pile[name]
    setCurrent(next)
  }

  function persist() {
    // editing a built-in list and keeping its name: the saved deck takes the built-in's place
    const builtIn = decks.some((d) => d.id?.startsWith('starter:') && d.id === current.id && d.name === current.name)
    const saved = saveDeck(current) // one deck, by id (local + account)
    setCurrent(saved)
    setDecks(loadDecks())
    // say what happened: Save used to do nothing, silently, for a deck named like a built-in list
    setShowLink(false)
    setImportMsg(saved.id?.startsWith('starter:')
      ? `"${saved.name}" is the built-in list with nothing changed, so there is nothing to save.`
      : builtIn
        ? `Saved "${saved.name}" as your own deck. It takes the built-in list's place in your deck pickers; delete it to get the built-in list back.`
        : `Saved "${saved.name}".`)
  }
  function removeCurrent() {
    if (current.id) deleteDeckById(current.id)
    const remaining = loadDecks()
    setDecks(remaining)
    setCurrent(remaining[0] ?? emptyDeck())
  }

  return (
    <ArtProvider value={artCtxFromMap(current.art)}>
    <div className="deckbuilder">
      <div className="db-toolbar">
        <button onClick={onBack}>← Back</button>
        <select
          value={current.id ?? ''}
          onChange={(e) => {
            const d = decks.find((x) => x.id === e.target.value)
            if (d) setCurrent(structuredClone(d))
          }}
        >
          {decks.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <button onClick={() => setCurrent(emptyDeck())}>New</button>
        <input value={current.name} onChange={(e) => setCurrent({ ...current, name: e.target.value })} />
        <button onClick={persist}>Save</button>
        <button onClick={removeCurrent} disabled={!current.id || decks.every((d) => d.id !== current.id)} title="Delete this deck">🗑 Delete</button>
        {current.source && current.id && (
          <button onClick={syncDeck} disabled={importing} title={`Re-import from ${current.source} — matches upstream changes (keeps your local name)`}>
            {importing ? 'Syncing…' : '🔄 Sync'}
          </button>
        )}
        <button data-link-open className={showLink ? 'selected' : ''} onClick={() => { setShowLink(!showLink); setImportMsg(null) }} title="Paste a sorcerytcg.com deck link: see the deck, name it, and add it to your decks">🔗 Add from sorcerytcg.com</button>
        <button data-pkg-open className={showPackages ? 'selected' : ''} onClick={() => setShowPackages(!showPackages)} title="Add a ready-made group of cards: Fire Charge rush, North–South edge crossers, Archimago's magics, removal, sites and more">📦 Packages</button>
        <button onClick={() => setShowImport(!showImport)}>Import / Export</button>
        <label className={`db-sleeved${isSleeved ? ' on' : ''}`} title="Mark this deck as built in paper. Its cards are then flagged in your other builds, so you can see which copies are already in a deck box.">
          <input type="checkbox" data-sleeved checked={isSleeved} onChange={(e) => setSleeved(current.name, e.target.checked)} /> 🧤 Sleeved in paper
        </label>
      </div>

      {importMsg && !showLink && <div className="db-msg" data-link-msg>{importMsg}</div>}
      {showLink && (
        <div className="panel db-linkimport" data-link-import>
          <h3 style={{ margin: '0 0 8px' }}>🔗 Add a deck from sorcerytcg.com</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
            <input
              data-link-url
              value={importUrl}
              autoFocus
              onChange={(e) => { setImportUrl(e.target.value); setLinkPreview(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') void importDeckFromLink() }}
              placeholder="Paste a sorcerytcg.com deck link (https://sorcerytcg.com/decks/…) or its id"
              style={{ flex: '1 1 320px', padding: 6 }}
            />
            <button data-link-fetch onClick={importDeckFromLink} disabled={importing || !importUrl.trim()}>
              {importing ? 'Fetching…' : 'Fetch deck'}
            </button>
          </div>
          {!linkPreview && (
            <div style={{ fontSize: 12, marginBottom: 8, opacity: 0.7 }}>
              Only <b>public</b> decks can be fetched: set the deck's visibility to public on sorcerytcg.com first.
            </div>
          )}
          {linkPreview && (() => {
            const d = linkPreview.deck
            const n = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0)
            return (
              <div className="db-linkpreview" data-link-preview>
                <p style={{ margin: '0 0 8px' }}>
                  <b>{d.name}</b>{d.avatar ? <> · {d.avatar}</> : null} · {n(d.spellbook)} spells · {n(d.atlas)} sites{n(d.collection) ? ` · ${n(d.collection)} in collection` : ''}
                  {previewProblems.length > 0
                    ? <span style={{ color: '#ffb36b' }}> · {previewProblems.length} problem{previewProblems.length === 1 ? '' : 's'} to fix after adding ({previewProblems[0].msg}{previewProblems.length > 1 ? '…' : ''})</span>
                    : <span style={{ color: '#8fd39b' }}> · ready to play</span>}
                </p>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  Name
                  <input data-link-name value={linkPreview.name} maxLength={60} style={{ flex: '1 1 240px', padding: 6 }}
                    onChange={(e) => setLinkPreview({ ...linkPreview, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') addPreviewed() }} />
                </label>
                {nameTaken && <div style={{ fontSize: 12, color: '#ffb36b', marginTop: 4 }}>You already have a deck with this name; this adds a second one.</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button data-link-add className="db-add" onClick={addPreviewed}>Add to my decks</button>
                  <button onClick={() => setLinkPreview(null)}>Cancel</button>
                </div>
              </div>
            )
          })()}
          {importMsg && <div data-link-msg style={{ fontSize: 13, marginTop: 8, opacity: 0.9 }}>{importMsg}</div>}
        </div>
      )}

      {pkgUndo && (
        <div className="db-msg db-pkg-msg" data-pkg-msg>
          📦 Added <b>{pkgUndo.name}</b>: {pkgUndo.added} card{pkgUndo.added === 1 ? '' : 's'}. Save to keep it.{' '}
          <button data-pkg-undo onClick={() => { setCurrent(pkgUndo.before); setPkgUndo(null) }}>Undo</button>
          <button title="Dismiss" onClick={() => setPkgUndo(null)}>✕</button>
        </div>
      )}
      {showPackages && (
        <div className="panel db-pkgpanel" data-pkg-panel>
          <h3 style={{ margin: '0 0 8px' }}>📦 Card packages <span className="db-pkg-sub">groups of cards that do one job together. Open one to see what it adds, then add it in one click.</span></h3>
          <PackagePicker deck={current} onAdd={addPackage} onHover={setHover} />
        </div>
      )}

      {showImport && (
        <div className="panel">
          <div style={{ fontSize: 12, marginBottom: 8, opacity: 0.75 }}>
            Paste a deck list to replace this deck's cards, or copy this one out. To add a deck from a sorcerytcg.com link, use <b>🔗 Add from sorcerytcg.com</b> above.
          </div>
          <textarea rows={8} value={importText || deckToText(current)} onChange={(e) => setImportText(e.target.value)} style={{ width: '100%' }} />
          <button
            onClick={() => {
              // Parse whatever the textarea is actually showing: the edited text if any,
              // otherwise the current deck's own text (so this never nukes a loaded deck).
              const text = importText.trim() ? importText : deckToText(current)
              const parsed = normalizeZones({
                ...parseDeckText(current.name, text),
                id: current.id, // keep it the SAME deck, don't detach into a new one
                fromCollection: current.fromCollection,
                source: current.source, // keep the deck linked to its source for Sync
              })
              setCurrent(parsed)
              setShowImport(false)
              setImportText('')
            }}
          >
            Apply text to deck
          </button>
        </div>
      )}

      <div className="db-columns">
        <div className="db-left">
          <div className="db-viewtabs" role="tablist">
            <button type="button" role="tab" aria-selected={leftView === 'deck'} data-view="deck" className={leftView === 'deck' ? 'active' : ''} onClick={() => setLeftView('deck')}>
              🃏 My deck <span>{spellCount + siteCount + collCount + (current.avatar ? 1 : 0)}</span>
            </button>
            <button type="button" role="tab" aria-selected={leftView === 'cards'} data-view="cards" className={leftView === 'cards' ? 'active' : ''} onClick={() => setLeftView('cards')}>
              🔎 Add cards
            </button>
            {leftView === 'cards' && <span className="db-viewhint">{mobile ? 'Tap a card to read it, then Add.' : `Click a card to add it to the ${rightView === 'collection' ? 'collection' : 'deck'}.`}</span>}
          </div>
          {/* both stay mounted, so the search keeps its filters while you look at the deck */}
          <div style={leftView === 'deck' ? undefined : { display: 'none' }}>
            <DeckVisual
              deck={current}
              sitesInSpellbook={sitesInSpellbook}
              onAdd={addTo}
              onRemove={removeCard}
              onMove={moveCard}
              onHover={setHover}
              onArt={setArtPick}
              onBrowse={browseCards}
              inUse={(n) => { const uses = inUse.get(n); return uses ? describeInUse(uses) : null }}
              mobile={mobile}
              hovered={hover}
            />
          </div>
          <div style={leftView === 'cards' ? undefined : { display: 'none' }}>
            <CardSearch
              key={browse.n}
              initialType={browse.type}
              inDeck={(n) => (current.avatar === n ? 1 : 0) + (current.spellbook[n] ?? 0) + (current.atlas[n] ?? 0) + (current.collection?.[n] ?? 0)}
              onPick={addCard}
              onHover={setHover}
              hovered={hover}
              mobile={mobile}
              collection={collection}
              myCardsOnly={collectionMode}
              onMyCardsOnlyChange={(v) => {
                setCollectionMode(v)
                setCurrent({ ...current, fromCollection: v || undefined })
              }}
            />
          </div>
        </div>

        <div className="db-deck">
          <div className="db-tabs">
            <button className={rightView === 'deck' ? 'active' : ''} onClick={() => setRightView('deck')}>
              Main deck ({spellCount + siteCount})
            </button>
            <button className={rightView === 'collection' ? 'active' : ''} onClick={() => setRightView('collection')}>
              Collection ({collCount})
            </button>
          </div>

          {rightView === 'deck' ? (
            <>
              <h3>Avatar: {current.avatar || <i>none</i>}</h3>
              <h3>Spellbook ({spellCount}/{MIN_SPELLBOOK}+){sitesInSpellbook && ' — sites included'}</h3>
              {Object.entries(current.spellbook).map(([n, c]) => (
                <div key={n} className="db-row" onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(null)}>
                  <span>{c}× {n}</span>
                  {usedTag(n)}
                  {printingsFor(n).length > 0 && <button title="Choose art" className={current.art?.[n] ? 'art-on' : ''} onClick={() => setArtPick(n)}>🎨</button>}
                  <button onClick={() => removeCard('spellbook', n)}>−</button>
                </div>
              ))}
              <h3>{sitesInSpellbook ? <>Atlas <i>(empty — {current.avatar} keeps sites in the spellbook)</i></> : <>Atlas ({siteCount}/{MIN_ATLAS}+)</>}</h3>
              {Object.entries(current.atlas).map(([n, c]) => (
                <div key={n} className="db-row" onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(null)}>
                  <span>{c}× {n}</span>
                  {usedTag(n)}
                  {printingsFor(n).length > 0 && <button title="Choose art" className={current.art?.[n] ? 'art-on' : ''} onClick={() => setArtPick(n)}>🎨</button>}
                  <button onClick={() => removeCard('atlas', n)}>−</button>
                </div>
              ))}
            </>
          ) : (
            <>
              <h3>Collection ({collCount})</h3>
              <p className="db-hint">Cards outside the deck that “from your collection” spells (Silver Bullet, Toolbox, Molten Maar…) may fetch. Click cards on the left to add them here.</p>
              {Object.entries(current.collection ?? {}).map(([n, c]) => (
                <div key={n} className="db-row" onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(null)}>
                  <span>{c}× {n}</span>
                  {usedTag(n)}
                  {printingsFor(n).length > 0 && <button title="Choose art" className={current.art?.[n] ? 'art-on' : ''} onClick={() => setArtPick(n)}>🎨</button>}
                  <button onClick={() => removeCard('collection', n)}>−</button>
                </div>
              ))}
              {collCount === 0 && <div className="db-hint"><i>No cards in the collection yet.</i></div>}
            </>
          )}

          <div className="db-problems">
            {problems.map((p, i) => (
              <div key={i} className={p.level}>
                {p.msg}
              </div>
            ))}
            {problems.length === 0 && <div className="okmsg">Deck is legal ✓</div>}
            {sharedCount > 0 && (
              <div className="db-sharednote" title="Cards in this deck that one of your other sleeved decks is using — see the 🧤 tags above">
                🧤 {sharedCount} card{sharedCount === 1 ? '' : 's'} here {sharedCount === 1 ? 'is' : 'are'} also in your other sleeved decks
              </div>
            )}
          </div>
        </div>

        <div className="db-preview">
          {artPick ? (
            <div className="art-picker">
              <div className="art-picker-head">
                <b>{artPick}</b>
                <button title="Close" onClick={() => setArtPick(null)}>✕</button>
              </div>
              <div className="art-grid">
                {printingsFor(artPick).map((p) => {
                  const cur = current.art?.[artPick]
                  const sel = cur ? cur === p.slug : !!p.default
                  return (
                    <button
                      key={p.slug}
                      className={`art-opt ${sel ? 'sel' : ''}`}
                      title={p.artist ? `${p.set} — art by ${p.artist}` : p.set}
                      onClick={() => setArt(artPick, p.default ? null : p.slug)}
                    >
                      <CardImg name={artPick} art={p.slug} className="art-thumb" />
                      <span>{p.set}{p.default ? ' · default' : ''}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : hover ? (
            <>
              {mobile && findCard(hover) && (
                <button className="db-mobile-add" onClick={() => { const c = findCard(hover); if (c) addCard(c) }}>
                  ＋ Add {rightView === 'collection' ? 'to collection' : 'to deck'}
                </button>
              )}
              <CardHover name={hover} />
            </>
          ) : <DeckAnalysis deck={current} />}
        </div>
      </div>
    </div>
    </ArtProvider>
  )
}

/** Live read-out of the current main deck (spellbook + atlas): mechanic coverage,
 *  mana-cost curve, and element balance. Purely descriptive — no warnings, since
 *  Sorcery decks legitimately skip whole categories. */
function DeckAnalysis({ deck }: { deck: DeckList }) {
  const a = useMemo(() => {
    const main = [...Object.entries(deck.spellbook), ...Object.entries(deck.atlas)]
    const total = main.reduce((s, [, c]) => s + c, 0)

    // mechanic coverage (copies of cards carrying each role's tag)
    const coverage = ANALYSIS_ROLES.map(([label, tag]) => {
      let n = 0
      for (const [name, copies] of main) if (cardTags(name).includes(tag)) n += copies
      return { label, n }
    })
    const covMax = Math.max(1, ...coverage.map((c) => c.n))

    // mana-cost curve — only cards with a printed cost (sites have none)
    const buckets = ['1', '2', '3', '4', '5', '6+']
    const curve = new Array(buckets.length).fill(0)
    for (const [name, copies] of main) {
      const cost = findCard(name)?.cost
      if (cost == null) continue
      curve[Math.min(Math.max(cost, 1), 6) - 1] += copies
    }
    const curveMax = Math.max(1, ...curve)

    // element balance (a multi-element card counts toward each of its elements)
    const elems = ['air', 'earth', 'fire', 'water'] as const
    const byElem: Record<string, number> = { air: 0, earth: 0, fire: 0, water: 0, none: 0 }
    for (const [name, copies] of main) {
      const els = (findCard(name)?.elements ?? []).map((e) => e.toLowerCase())
      if (els.length === 0) byElem.none += copies
      for (const e of els) if (e in byElem) byElem[e] += copies
    }

    return { total, coverage, covMax, buckets, curve, curveMax, elems, byElem }
  }, [deck])

  const ELEM_GLYPH: Record<string, string> = { air: '🜁', earth: '🜃', fire: '🜂', water: '🜄', none: '◇' }

  if (a.total === 0) return <div className="db-analysis db-analysis-empty">Add cards to see a deck analysis.</div>

  return (
    <div className="db-analysis">
      <h4>📊 Deck analysis <span className="da-total">{a.total} cards</span></h4>

      <div className="da-section">
        <div className="da-title">Mechanic coverage</div>
        {a.coverage.map((c) => (
          <div key={c.label} className="da-cov">
            <span className="da-cov-label">{c.label}</span>
            <span className="da-bar"><span className="da-bar-fill" style={{ width: `${(c.n / a.covMax) * 100}%` }} /></span>
            <span className="da-cov-n">{c.n}</span>
          </div>
        ))}
      </div>

      <div className="da-section">
        <div className="da-title">Mana curve</div>
        <div className="da-curve">
          {a.curve.map((n, i) => (
            <div key={i} className="da-col" title={`cost ${a.buckets[i]}: ${n}`}>
              <span className="da-col-n">{n || ''}</span>
              <span className="da-col-bar" style={{ height: `${(n / a.curveMax) * 100}%` }} />
              <span className="da-col-x">{a.buckets[i]}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="da-section">
        <div className="da-title">Elements</div>
        <div className="da-elems">
          {(['air', 'earth', 'fire', 'water', 'none'] as const).map((e) =>
            a.byElem[e] > 0 ? (
              <span key={e} className={`da-elem elem-${e}`} title={e}>
                {ELEM_GLYPH[e]} {a.byElem[e]}
              </span>
            ) : null,
          )}
        </div>
      </div>

      <DeckStats deck={deck} sections={['types', 'thresholds']} />
    </div>
  )
}
