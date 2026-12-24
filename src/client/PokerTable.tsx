import { useEffect, useMemo, useState } from 'react'
import {
  CLAIM_TYPES,
  SUITS,
  claimError,
  compareClaims,
  describeClaim,
  rankName,
  type Card,
  type Claim,
  type PokerRoundResult,
  type PokerView,
  type Suit,
} from '../shared/games/liarsPoker'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { pokerOdds } from '../shared/odds'
import { counter, popStyle } from './Die'
import { GameTable, Hand, callMoods, type Verdict } from './GameTable'
import { OddsLine, displayName, useEzMode } from './common'

const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
const ALL_SUITS: Suit[] = [0, 1, 2, 3]

const TYPE_LABELS: Record<Claim['type'], string> = {
  high: 'High card',
  pair: 'Pair',
  twoPair: 'Two pair',
  trips: 'Three of a kind',
  straight: 'Straight',
  flush: 'Flush',
  fullHouse: 'Full house',
  quads: 'Four of a kind',
  straightFlush: 'Straight flush',
}

type RankKey = 'rank' | 'high' | 'low' | 'trips' | 'pair'
type Field = { key: RankKey; label: string; min?: number } | { key: 'suit'; label: string }

const FIELDS: Record<Claim['type'], Field[]> = {
  high: [{ key: 'rank', label: 'Rank' }],
  pair: [{ key: 'rank', label: 'Rank' }],
  twoPair: [{ key: 'high', label: 'Higher pair' }, { key: 'low', label: 'Lower pair' }],
  trips: [{ key: 'rank', label: 'Rank' }],
  straight: [{ key: 'high', label: 'Up to', min: 5 }],
  flush: [{ key: 'suit', label: 'Suit' }, { key: 'high', label: 'High card', min: 6 }],
  fullHouse: [{ key: 'trips', label: 'Three of', min: 2 }, { key: 'pair', label: 'Pair of' }],
  quads: [{ key: 'rank', label: 'Rank' }],
  straightFlush: [{ key: 'suit', label: 'Suit' }, { key: 'high', label: 'Up to', min: 5 }],
}

/** Every structurally valid claim, lowest first. */
const ALL_CLAIMS: Claim[] = (() => {
  const out: Claim[] = []
  for (const rank of RANKS) out.push({ type: 'high', rank }, { type: 'pair', rank }, { type: 'trips', rank }, { type: 'quads', rank })
  for (const high of RANKS) {
    for (const low of RANKS) {
      if (low < high) out.push({ type: 'twoPair', high, low })
      if (low !== high) out.push({ type: 'fullHouse', trips: high, pair: low })
    }
    if (high >= 5) out.push({ type: 'straight', high })
    for (const suit of ALL_SUITS) {
      if (high >= 6) out.push({ type: 'flush', suit, high })
      if (high >= 5) out.push({ type: 'straightFlush', suit, high })
    }
  }
  return out.sort(compareClaims)
})()

const lowestAbove = (bid: Claim | null, type?: Claim['type']) =>
  ALL_CLAIMS.find((c) => (!type || c.type === type) && (!bid || compareClaims(c, bid) > 0))

const isRed = (s: Suit) => s === 1 || s === 2

function PlayingCard({ card, hit, order }: { card: Card; hit?: boolean; order?: number }) {
  return (
    <span
      className={`card-face${isRed(card.suit) ? ' red' : ''}${hit ? ' hit' : ''}${hit && order !== undefined ? ' pop' : ''}`}
      style={order === undefined ? undefined : popStyle(order)}
    >
      <span>{rankName(card.rank)}</span>
      <span>{SUITS[card.suit]}</span>
    </span>
  )
}

/** A claim short enough for the plate in front of a player: "2×K", "♠ flush". */
function shortClaim(c: Claim): string {
  switch (c.type) {
    case 'high': return `${rankName(c.rank)} high`
    case 'pair': return `2×${rankName(c.rank)}`
    case 'twoPair': return `2×${rankName(c.high)} 2×${rankName(c.low)}`
    case 'trips': return `3×${rankName(c.rank)}`
    case 'straight': return `to ${rankName(c.high)}`
    case 'flush': return `${SUITS[c.suit]} flush`
    case 'fullHouse': return `3×${rankName(c.trips)} 2×${rankName(c.pair)}`
    case 'quads': return `4×${rankName(c.rank)}`
    case 'straightFlush': return `${SUITS[c.suit]} to ${rankName(c.high)}`
  }
}

/** Cards that contribute to a claim, for highlighting on reveal. */
function relevant(c: Claim, card: Card): boolean {
  const straight = (high: number) => [0, 1, 2, 3, 4].map((i) => (high - i === 1 ? 14 : high - i))
  switch (c.type) {
    case 'high': case 'pair': case 'trips': case 'quads': return card.rank === c.rank
    case 'twoPair': return card.rank === c.high || card.rank === c.low
    case 'fullHouse': return card.rank === c.trips || card.rank === c.pair
    case 'straight': return straight(c.high).includes(card.rank)
    case 'flush': return card.suit === c.suit && card.rank <= c.high
    case 'straightFlush': return card.suit === c.suit && straight(c.high).includes(card.rank)
  }
}

export function PokerTable({ state, room, run }: { state: StateMsg; room: RoomView; run: Run }) {
  const g = state.game as PokerView
  const nameOf = (id: string | null) => displayName(room, id)
  const me = g.players.find((p) => p.id === state.you)
  const myTurn = g.turnPlayerId === state.you

  return (
    <GameTable
      game="poker" state={state} room={room} run={run} view={g}
      head={
        <>
          Round {g.round} · {g.totalCards} cards · out after {g.config.maxCards}
          {g.decks > 1 && <> · <span className="two-decks" title="Two decks are shuffled together, so duplicate cards (like two A♠) can appear">🂠🂠 2 decks</span></>}
        </>
      }
      seat={(p) => ({
        out: p.cardCount === 0,
        body: (
          <div className="seat-items" aria-label={`${p.cardCount} cards`}>
            {p.cardCount === 0 ? <span className="muted">out</span> : Array.from({ length: p.cardCount }, (_, i) => <span key={i} className="card-back" />)}
          </div>
        ),
      })}
      bid={g.bid} bidText={(b) => describeClaim(b.claim)} bidShort={(b) => shortClaim(b.claim)}
      bidBig={(b) => <span className="bid-words">{describeClaim(b.claim)}</span>} bidVerb={["says there's", "say there's"]} opening={['open the bidding', 'opens the bidding']}
      odds={g.bid && <PokerOdds view={g} you={state.you} claim={g.bid.claim} />}
      verdict={g.lastResult && verdict(g.lastResult, nameOf, state.you)}
      hand={me?.hand?.length ? me.hand.map((c, i) => <PlayingCard key={i} card={c} hit={!!g.bid && relevant(g.bid.claim, c)} />) : null}
    >
      {myTurn && <ClaimPicker view={g} you={state.you} run={run} />}
    </GameTable>
  )
}

function ClaimPicker({ view: g, you, run }: { view: PokerView; you: string; run: Run }) {
  const current = g.bid?.claim ?? null
  // Server sends a fresh object each update; key the default on its content.
  const currentKey = JSON.stringify(current)
  const initial = useMemo(() => lowestAbove(current), [currentKey])
  const [claim, setClaim] = useState<Claim | undefined>(initial)
  useEffect(() => setClaim(initial), [initial])

  if (!claim) {
    return (
      <div className="controls">
        <p>Nothing beats a royal flush in ♠. Call it!</p>
        <button className="danger" onClick={() => run({ t: 'game:action', action: { type: 'call' } })}>Liar!</button>
      </div>
    )
  }

  const pickType = (type: Claim['type']) => setClaim(lowestAbove(current, type) ?? ALL_CLAIMS.find((c) => c.type === type))
  const set = (key: string, value: number) => setClaim({ ...claim, [key]: value } as Claim)
  const problem = claimError(claim) ?? (current && compareClaims(claim, current) <= 0 ? 'Must beat the current bid' : null)
  const typeAvailable = (t: Claim['type']) => !!lowestAbove(current, t)

  return (
    <div className="controls">
      <div className="hand-types">
        {CLAIM_TYPES.map((t) => (
          <button key={t} className={claim.type === t ? 'selected' : ''} disabled={!typeAvailable(t)} onClick={() => pickType(t)}>
            {TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      {FIELDS[claim.type].map((f) => {
        const value = (claim as unknown as Record<string, number>)[f.key]
        return (
          <div key={f.key} className="field">
            <span className="muted small">{f.label}</span>
            <div className={f.key === 'suit' ? 'suit-row' : 'rank-row'}>
              {f.key === 'suit'
                ? ALL_SUITS.map((s) => (
                    <button key={s} className={`${value === s ? 'selected' : ''}${isRed(s) ? ' red' : ''}`} onClick={() => set('suit', s)}>
                      {SUITS[s]}
                    </button>
                  ))
                : RANKS.filter((r) => r >= (f.min ?? 2)).map((r) => (
                    <button key={r} className={value === r ? 'selected' : ''} onClick={() => set(f.key, r)}>
                      {rankName(r)}
                    </button>
                  ))}
            </div>
          </div>
        )
      })}
      {!problem && <PokerOdds view={g} you={you} claim={claim} label="Chance your bid is true" />}
      <div className="actions">
        <button className="primary" disabled={!!problem} onClick={() => run({ t: 'game:action', action: { type: 'bid', claim } })}>
          {problem ?? `Bid ${describeClaim(claim)}`}
        </button>
        {g.bid && <button className="danger" onClick={() => run({ t: 'game:action', action: { type: 'call' } })}>Liar!</button>}
      </div>
    </div>
  )
}

/** EZ mode odds for a poker claim, by simulation: blind, and counting your own cards if you're playing. */
function PokerOdds({ view, you, claim, label }: { view: PokerView; you: string; claim: Claim; label?: string }) {
  const ez = useEzMode()
  const hand = view.players.find((p) => p.id === you)?.hand
  const key = `${JSON.stringify(claim)}|${JSON.stringify(hand)}|${view.totalCards}|${view.decks}`
  const odds = useMemo(
    () => (ez ? { blind: pokerOdds(view, you, claim, false), withHand: hand?.length ? pokerOdds(view, you, claim, true) : undefined } : null),
    [ez, key], // eslint-disable-line react-hooks/exhaustive-deps
  )
  return odds && <OddsLine label={label} blind={odds.blind} withHand={odds.withHand} />
}

function verdict(r: PokerRoundResult, nameOf: (id: string) => string, you: string): Verdict {
  const who = (id: string) => (id === you ? 'You' : nameOf(id))
  const loser = who(r.loserId)
  const outcome = r.eliminatedId
    ? `${loser} ${r.loserId === you ? 'are' : 'is'} out!`
    : `${loser} ${r.loserId === you ? 'get' : 'gets'} an extra card.`
  const next = counter()

  return {
    word: r.existed ? "It's true!" : 'Liar!', tone: r.existed ? 'good' : 'bad', moods: callMoods(!r.existed, r.bid.by, r.callerId),
    text: (
      <>
        {who(r.callerId)} called Liar on {r.bid.by === you ? 'your' : `${nameOf(r.bid.by)}'s`} {describeClaim(r.bid.claim)}.<br />
        It <strong>{r.existed ? 'was there' : "wasn't there"}</strong>. {outcome}
      </>
    ),
    hands: Object.entries(r.hands).filter(([, h]) => h.length).map(([id, hand]) => (
      <Hand key={id} name={nameOf(id)}>
        {hand.map((c, i) => {
          const hit = relevant(r.bid.claim, c)
          return <PlayingCard key={i} card={c} hit={hit} order={next(hit)} />
        })}
      </Hand>
    )),
  }
}
