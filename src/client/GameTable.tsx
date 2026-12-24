import type { ReactNode } from 'react'
import type { GameType } from '../shared/constants'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { BotTips, Countdown, GameOver, TableHead, displayName } from './common'

/** The parts of a game's view that every table shows the same way. */
interface TableView<P, B> {
  phase: 'bidding' | 'reveal' | 'over'
  players: P[]
  turnPlayerId: string | null
  history: B[]
  winnerId: string | null
}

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
  /** Verb after the bidder's name, e.g. "bids". */
  bidVerb: string
  /** Shown before the first bid, for you and for someone else, e.g. ["open the bidding", "opens the bidding"]. */
  opening: [you: string, other: string]
  odds?: ReactNode
  /** Replaces "Waiting for <name>" on other players' turns. */
  waiting?: ReactNode
  historyLabel?: string
  reveal: ReactNode
  /** Your hand and controls. */
  children?: ReactNode
}

/** Layout shared by every game: seats, the current bid, whose turn it is, reveal, winner and history. */
export function GameTable<P extends { id: string }, B extends { by: string }>({
  game, state, room, run, view: g, head, seat, bid, bidText, bidVerb, opening, odds, waiting, historyLabel = 'Bid history', reveal, children,
}: Props<P, B>) {
  const { you } = state
  const nameOf = (id: string | null) => displayName(room, id)
  const myTurn = g.turnPlayerId === you
  const bidding = g.phase === 'bidding'

  return (
    <div className="table">
      <TableHead room={room} you={you} run={run}>{head}</TableHead>

      <ul className="seats">
        {g.players.map((p) => {
          const rp = room.players.find((r) => r.id === p.id)
          const last = [...g.history].reverse().find((b) => b.by === p.id)
          const { out, body } = seat(p)
          return (
            <li key={p.id} className={[g.turnPlayerId === p.id && 'turn', out && 'out', !rp?.connected && 'away'].filter(Boolean).join(' ')}>
              <div className="seat-name">
                {nameOf(p.id)}
                {p.id === you && <span className="muted"> (you)</span>}
                {rp?.left ? <span className="muted"> · left</span> : !rp?.connected && <span className="muted"> · away</span>}
              </div>
              {body}
              {last && bidding && <div className="seat-bid">{bidText(last)}</div>}
            </li>
          )
        })}
      </ul>

      <div className="center-bid">
        {bid ? (
          <>
            <div className="muted small">{nameOf(bid.by)} {bidVerb}</div>
            <div className="big">{bidText(bid)}</div>
            {bidding && odds}
          </>
        ) : bidding ? (
          <div className="muted">{myTurn ? `You ${opening[0]}` : `${nameOf(g.turnPlayerId)} ${opening[1]}`}</div>
        ) : null}
        {bidding && (
          <div className="turn-line">
            {myTurn ? <strong>Your turn</strong> : waiting ?? <>Waiting for {nameOf(g.turnPlayerId)}</>}
            {room.deadline && <> · <Countdown deadline={room.deadline} /></>}
          </div>
        )}
      </div>

      {reveal}

      {g.phase === 'over' && <GameOver winnerId={g.winnerId} room={room} you={you} run={run} />}

      {children}

      {g.history.length > 0 && bidding && (
        <details className="history">
          <summary>{historyLabel} ({g.history.length})</summary>
          <ol>{g.history.map((b, i) => <li key={i}>{nameOf(b.by)}: {bidText(b)}</li>)}</ol>
        </details>
      )}

      {room.players.some((p) => p.bot) && <BotTips game={game} />}
    </div>
  )
}

/** "Next round in 4s", under a reveal. */
export function NextRound({ deadline }: { deadline: number | null }) {
  return (
    <p className="muted small">
      {deadline ? <>Next round in <Countdown deadline={deadline} urgentAt={0} /></> : 'Next round starting…'}
    </p>
  )
}
