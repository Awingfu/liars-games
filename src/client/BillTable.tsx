import { DIGITS, type BillResult, type BillView } from '../shared/games/dollarBill'
import { billAsDice } from '../shared/games/dollarBillBot'
import { isLegalRaise, type Bid } from '../shared/games/liarsDice'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { BigCount, CountControls, CountOdds } from './CountBid'
import { counter, popStyle } from './Die'
import { GameTable, Hand, callMoods, type Verdict } from './GameTable'
import { Lives, displayName } from './common'

const bidText = (b: Bid) => `${b.qty} × ${b.face}s`

/** A bill's serial number, with the digits that match a bid highlighted. `next` numbers them for a reveal. */
function Bill({ digits, face, next }: { digits: number[]; face?: number; next?: (hit: boolean) => number }) {
  return (
    <span className="bill" role="img" aria-label={`bill ${digits.join(' ')}`}>
      <span className="bill-sign">$</span>
      {digits.map((d, i) => {
        const hit = d === face
        return <span key={i} className={`digit${hit ? ' hit' : ''}${hit && next ? ' pop' : ''}`} style={next && popStyle(next(hit))}>{d}</span>
      })}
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
      head={<>Round {g.round} · {g.totalDigits} digits</>}
      seat={(p) => ({ out: p.lives === 0, body: <Lives lives={p.lives} of={g.config.lives} /> })}
      bid={g.bid} bidText={bidText} bidBig={(b) => <BigCount bid={b} />}
      bidVerb={['says there are', 'say there are']} opening={['open the bidding', 'opens the bidding']}
      odds={g.bid && <CountOdds view={asDice} you={state.you} bid={g.bid} />}
      verdict={g.lastResult && verdict(g.lastResult, nameOf, state.you)}
      hand={mine?.length ? <Bill digits={mine} face={g.bid?.face} /> : null}
    >
      {g.turnPlayerId === state.you && (
        <CountControls
          bid={g.bid} total={g.totalDigits} faces={DIGITS} faceNode={String} bidText={bidText} className="digits"
          legalRaise={(prev, next) => isLegalRaise(prev, next, false)}
          odds={(b) => <CountOdds view={asDice} you={state.you} bid={b} label="Chance your bid is true" />}
          liarTitle="The bid is too high. If you're right the bidder loses a life; if not, you do" run={run}
        />
      )}
    </GameTable>
  )
}

function verdict(r: BillResult, nameOf: (id: string) => string, you: string): Verdict {
  const who = (id: string) => (id === you ? 'You' : nameOf(id))
  const isYou = r.loserId === you
  const lied = r.actualCount < r.bid.qty
  const next = counter()
  return {
    word: lied ? 'Liar!' : "It's true!", tone: lied ? 'bad' : 'good', moods: callMoods(lied, r.bid.by, r.callerId),
    text: (
      <>
        {who(r.callerId)} called Liar on {r.bid.by === you ? 'your' : `${nameOf(r.bid.by)}'s`} {bidText(r.bid)}.<br />
        There {r.actualCount === 1 ? 'was' : 'were'} <strong>{r.actualCount}</strong>.{' '}
        {r.eliminatedId ? `${who(r.loserId)} ${isYou ? 'are' : 'is'} out!` : `${who(r.loserId)} ${isYou ? 'lose' : 'loses'} a life.`}
      </>
    ),
    hands: Object.entries(r.hands).filter(([, d]) => d.length).map(([id, digits]) => (
      <Hand key={id} name={nameOf(id)}><Bill digits={digits} face={r.bid.face} next={next} /></Hand>
    )),
  }
}
