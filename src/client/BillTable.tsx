import { DIGITS, type BillResult, type BillView } from '../shared/games/dollarBill'
import { billAsDice } from '../shared/games/dollarBillBot'
import { isLegalRaise, type Bid } from '../shared/games/liarsDice'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { CountControls, CountOdds } from './CountBid'
import { GameTable, NextRound } from './GameTable'
import { Lives, displayName } from './common'

const bidText = (b: Bid) => `${b.qty} × ${b.face}s`

/** A bill's serial number, with the digits that match a bid highlighted. */
function Bill({ digits, face }: { digits: number[]; face?: number }) {
  return (
    <span className="bill" role="img" aria-label={`bill ${digits.join(' ')}`}>
      <span className="bill-sign">$</span>
      {digits.map((d, i) => <span key={i} className={`digit${d === face ? ' hit' : ''}`}>{d}</span>)}
    </span>
  )
}

export function BillTable({ state, room, run }: { state: StateMsg; room: RoomView; run: Run }) {
  const g = state.game as BillView
  const nameOf = (id: string | null) => displayName(room, id)
  const mine = g.players.find((p) => p.id === state.you)?.digits
  const asDice = billAsDice(g)

  return (
    <GameTable
      game="bill" state={state} room={room} run={run} view={g}
      head={<>Round {g.round} · {g.totalDigits} digits in play</>}
      seat={(p) => ({ out: p.lives === 0, body: <Lives lives={p.lives} of={g.config.lives} /> })}
      bid={g.bid} bidText={bidText} bidVerb="bids" opening={['open the bidding', 'opens the bidding']}
      odds={g.bid && <CountOdds view={asDice} you={state.you} bid={g.bid} />}
      reveal={g.lastResult && <Reveal result={g.lastResult} phase={g.phase} nameOf={nameOf} you={state.you} deadline={room.deadline} />}
    >
      {mine && mine.length > 0 && g.phase === 'bidding' && (
        <div className="my-hand">
          <div className="muted small">Your bill</div>
          <Bill digits={mine} face={g.bid?.face} />
        </div>
      )}
      {g.turnPlayerId === state.you && (
        <CountControls
          bid={g.bid} total={g.totalDigits} faces={DIGITS} faceText={String} bidText={bidText} className="digits"
          legalRaise={(prev, next) => isLegalRaise(prev, next, false)}
          odds={(b) => <CountOdds view={asDice} you={state.you} bid={b} label="Chance your bid is true" />}
          liarTitle="The bid is too high. If you're right the bidder loses a life; if not, you do" run={run}
        />
      )}
    </GameTable>
  )
}

function Reveal({ result: r, phase, nameOf, you, deadline }: { result: BillResult; phase: BillView['phase']; nameOf: (id: string) => string; you: string; deadline: number | null }) {
  const who = (id: string) => (id === you ? 'You' : nameOf(id))
  const isYou = r.loserId === you
  return (
    <div className="card reveal">
      <p>
        <strong>{who(r.callerId)}</strong> called Liar on {nameOf(r.bid.by)}'s <strong>{bidText(r.bid)}</strong>. There{' '}
        {r.actualCount === 1 ? 'was' : 'were'} <strong>{r.actualCount}</strong>.{' '}
        {r.eliminatedId ? `${who(r.loserId)} ${isYou ? 'are' : 'is'} out!` : `${who(r.loserId)} ${isYou ? 'lose' : 'loses'} a life.`}
      </p>
      <ul className="hands">
        {Object.entries(r.hands).filter(([, d]) => d.length).map(([id, digits]) => (
          <li key={id}>
            <span className="hand-name">{nameOf(id)}</span>
            <Bill digits={digits} face={r.bid.face} />
          </li>
        ))}
      </ul>
      {phase === 'reveal' && <NextRound deadline={deadline} />}
    </div>
  )
}
