import { useEffect, type ReactNode } from 'react'
import { GAME_NAMES, type GameType } from '../shared/constants'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { Character, Scene, type Mood } from './Scene'
import { BotTips, Countdown, GameOver, TableHead, displayName } from './common'
import { castLooks, strayLook } from './looks'

/** The parts of a game's view that every table shows the same way. */
interface TableView<P, B> {
  phase: 'bidding' | 'reveal' | 'over'
  round: number
  players: P[]
  turnPlayerId: string | null
  history: B[]
  winnerId: string | null
}

/** How a round ended. */
export interface Verdict {
  /** Stamped across the table, e.g. "Liar!". */
  word: string
  tone: 'bad' | 'good' | 'flat'
  text: ReactNode
  /** How the players involved take it; everyone else stays calm. */
  moods: Record<string, Mood>
  /** Everyone's hands, one <Hand> each. */
  hands?: ReactNode
}

/** After a Liar call: a caught bidder grows a nose; if the bid was true they look smug and the caller is sad. */
export const callMoods = (lied: boolean, bidderId: string, callerId: string): Record<string, Mood> =>
  lied ? { [bidderId]: 'caught' } : { [bidderId]: 'smug', [callerId]: 'sad' }

interface Props<P, B> {
  game: GameType
  state: StateMsg
  room: RoomView
  run: Run
  view: TableView<P, B>
  /** Status text at the top left. */
  head: ReactNode
  /** What a seat shows under the player's name, and whether they're out. */
  seat: (p: P) => { out: boolean; body: ReactNode }
  /** The bid to beat, if any. */
  bid: B | null
  bidText: (b: B) => string
  /** Compact form for the plates in front of players; defaults to `bidText`. */
  bidShort?: (b: B) => string
  /** The bid as shown in the middle of the table. */
  bidBig: (b: B) => ReactNode
  /** Verb after the bidder's name, for them and for you, e.g. ["says there are", "say there are"]. */
  bidVerb: [other: string, you: string]
  /** Shown before the first bid, for you and for someone else, e.g. ["open the bidding", "opens the bidding"]. */
  opening: [you: string, other: string]
  odds?: ReactNode
  /** Replaces "Waiting for <name>" on other players' turns. */
  waiting?: ReactNode
  historyLabel?: string
  verdict: Verdict | null
  /** Your dice, cards or bill, laid on the felt. */
  hand?: ReactNode
  /** Your controls, on your turn. */
  children?: ReactNode
}

/** Layout shared by every game: the table and who's at it, the current bid, the verdict, and your controls. */
export function GameTable<P extends { id: string }, B extends { by: string }>({
  game, state, room, run, view: g, head, seat, bid, bidText, bidShort = bidText, bidBig, bidVerb, opening, odds, waiting,
  historyLabel = 'Bid history', verdict, hand, children,
}: Props<P, B>) {
  const { you } = state
  const nameOf = (id: string | null) => displayName(room, id)
  const cast = castLooks(room.players)
  const lookOf = (id: string) => cast.get(id) ?? strayLook(id)
  const myTurn = g.turnPlayerId === you
  const bidding = g.phase === 'bidding'

  // Tall controls can leave a phone scrolled down; bring the table back when your turn or the round ends.
  useEffect(() => {
    if (!bidding || !myTurn) window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [bidding, myTurn])

  // Seat the others clockwise from your left; spectators see everyone in turn order.
  const at = g.players.findIndex((p) => p.id === you)
  const me = g.players[at]
  const others = [...g.players.slice(at + 1), ...g.players.slice(0, Math.max(0, at))]
  const mine = me && seat(me)
  const myMood = verdict?.moods[you] ?? 'calm'

  const seats = others.map((p) => {
    const rp = room.players.find((r) => r.id === p.id)
    const last = g.history.filter((b) => b.by === p.id).at(-1)
    const { out, body } = seat(p)
    const away = rp?.left ? 'left' : !rp?.connected && 'away'
    return {
      id: p.id,
      look: lookOf(p.id),
      mood: verdict?.moods[p.id],
      className: [bidding && g.turnPlayerId === p.id && 'turn', out && !verdict?.moods[p.id] && 'out', away && 'away'].filter(Boolean).join(' '),
      plate: (
        <>
          <div className="seat-name" title={nameOf(p.id)}>{nameOf(p.id)}</div>
          {rp?.bot && <div className="seat-level">{rp.bot}</div>}
          {body}
          {away ? <div className="seat-away">{away}</div>
            : last && bidding && <div className={`seat-bid${last === g.history.at(-1) ? ' current' : ''}`}>{bidShort(last)}</div>}
        </>
      ),
    }
  })

  const dock = (
    <>
      {me && g.phase === 'reveal' && myMood !== 'calm' && <div className="me-reacts"><Character look={lookOf(you)} mood={myMood} flip /></div>}
      {g.phase === 'over' && <GameOver winnerId={g.winnerId} look={g.winnerId ? lookOf(g.winnerId) : null} room={room} you={you} run={run} />}
      {!bidding && verdict?.hands && <ul className="hands">{verdict.hands}</ul>}
      {g.phase === 'reveal' && (
        <p className="next-round">
          {room.deadline ? <>Next round in <Countdown deadline={room.deadline} urgentAt={0} /></> : 'Next round starting…'}
        </p>
      )}
      {bidding && (
        <div className="turn-line">
          {me && <div className={`me${mine?.out ? ' out' : ''}`}><Character look={lookOf(you)} flip /></div>}
          <div className="turn-text">
            {myTurn ? <strong>Your turn!</strong> : <span>{waiting ?? <>Waiting for {nameOf(g.turnPlayerId)}</>}</span>}
            {mine ? mine.body : <span className="muted small">Watching. You'll play next game.</span>}
          </div>
          {room.deadline && <Countdown deadline={room.deadline} />}
        </div>
      )}
      {bidding && children}
    </>
  )

  return (
    <div className="table">
      <TableHead title={GAME_NAMES[game]} room={room} you={you} run={run}>{head}</TableHead>
      <Scene seats={seats} dock={dock}>
        {!bidding && verdict ? (
          <div className="verdict" key={`v${g.round}`} role="status">
            <div className={`stamp ${verdict.tone}`}>{verdict.word}</div>
            <p>{verdict.text}</p>
          </div>
        ) : (
          <div className="center-bid">
            {bid ? (
              <>
                <div className="bid-by">{bid.by === you ? `You ${bidVerb[1]}` : `${nameOf(bid.by)} ${bidVerb[0]}`}</div>
                <div className="bid-big" key={g.history.length}>{bidBig(bid)}</div>
                {odds}
              </>
            ) : bidding && (
              <div className="opening">{myTurn ? `You ${opening[0]}` : `${nameOf(g.turnPlayerId)} ${opening[1]}`}</div>
            )}
          </div>
        )}
        {bidding && hand && <div className="my-hand" key={`h${g.round}`}>{hand}</div>}
      </Scene>

      <div className="extras">
        {g.history.length > 0 && bidding && (
          <details className="history">
            <summary>{historyLabel} ({g.history.length})</summary>
            <ol>{g.history.map((b, i) => <li key={i}>{nameOf(b.by)}: {bidText(b)}</li>)}</ol>
          </details>
        )}
        {room.players.some((p) => p.bot) && <BotTips game={game} />}
      </div>
    </div>
  )
}

/** One player's revealed hand. */
export function Hand({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li>
      <span className="hand-name">{name}</span>
      <span className="hand-items">{children}</span>
    </li>
  )
}
