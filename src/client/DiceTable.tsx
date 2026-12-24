import { isLegalRaise, type Bid, type DiceView, type RoundResult } from '../shared/games/liarsDice'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { CountControls, CountOdds } from './CountBid'
import { GameTable, NextRound } from './GameTable'
import { displayName } from './common'

const FACE_CHARS = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅']

function Die({ face, hit, hidden }: { face?: number; hit?: boolean; hidden?: boolean }) {
  return (
    <span className={`die${hit ? ' hit' : ''}${hidden ? ' hidden' : ''}`} aria-label={hidden ? 'hidden die' : `die ${face}`}>
      {hidden ? '?' : FACE_CHARS[face!]}
    </span>
  )
}

const FACES = [1, 2, 3, 4, 5, 6]
const bidText = (b: Bid) => `${b.qty} × ${FACE_CHARS[b.face]}`
const counts = (face: number, die: number, onesWild: boolean) => die === face || (onesWild && face !== 1 && die === 1)

export function DiceTable({ state, room, run }: { state: StateMsg; room: RoomView; run: Run }) {
  const g = state.game as DiceView
  const nameOf = (id: string | null) => displayName(room, id)
  const me = g.players.find((p) => p.id === state.you)
  const myTurn = g.turnPlayerId === state.you

  return (
    <GameTable
      game="dice" state={state} room={room} run={run} view={g}
      head={<>Round {g.round} · {g.totalDice} dice in play</>}
      seat={(p) => ({
        out: p.diceCount === 0,
        body: (
          <div className="seat-dice">
            {p.diceCount === 0 ? <span className="muted">out</span> : Array.from({ length: p.diceCount }, (_, i) => <span key={i} className="pip" />)}
          </div>
        ),
      })}
      bid={g.bid} bidText={bidText} bidVerb="bids" opening={['open the bidding', 'opens the bidding']}
      odds={g.bid && <CountOdds view={g} you={state.you} bid={g.bid} />}
      reveal={g.lastResult && <Reveal result={g.lastResult} view={g} nameOf={nameOf} you={state.you} deadline={room.deadline} />}
    >
      {me && me.diceCount > 0 && g.phase !== 'over' && (
        <div className="my-hand">
          <div className="muted small">Your dice</div>
          <div className="dice-row">{me.dice?.map((d, i) => <Die key={i} face={d} hit={!!g.bid && counts(g.bid.face, d, g.config.onesWild)} />)}</div>
        </div>
      )}
      {myTurn && (
        <CountControls
          bid={g.bid} total={g.totalDice} faces={FACES} faceText={(f) => FACE_CHARS[f]!} bidText={bidText}
          legalRaise={(prev, next) => isLegalRaise(prev, next, g.config.onesWild)}
          odds={(b) => <CountOdds view={g} you={state.you} bid={b} label="Chance your bid is true" />}
          liarTitle="The bid is too high. If you're right the bidder loses a die; if not, you do" run={run}
          extra={g.config.spotOn && (
            <button aria-label="Spot on" title="The bid is exactly right. Get a die back if so, lose one if not" onClick={() => run({ t: 'game:action', action: { type: 'spotOn' } })}>Spot on</button>
          )}
        >
          {g.config.onesWild && (
            <p className="hint table-hint">
              1s are wild: they count toward every face except a bid on 1s. To bid 1s, use at least half the quantity
              (rounded up). To leave 1s, double it plus one.
            </p>
          )}
        </CountControls>
      )}
    </GameTable>
  )
}

function Reveal({ result: r, view: g, nameOf, you, deadline }: { result: RoundResult; view: DiceView; nameOf: (id: string) => string; you: string; deadline: number | null }) {
  const who = (id: string) => (id === you ? 'You' : nameOf(id))
  const call = r.kind === 'call' ? 'called Liar' : 'called Spot on'
  const outcome = r.gainerId
    ? `${who(r.gainerId)} ${r.gainerId === you ? 'gain' : 'gains'} a die!`
    : r.loserId
      ? `${who(r.loserId)} ${r.loserId === you ? 'lose' : 'loses'} a die.`
      : 'Exactly right!'

  return (
    <div className="card reveal">
      <p>
        <strong>{who(r.callerId)}</strong> {call} on {nameOf(r.bid.by)}'s <strong>{bidText(r.bid)}</strong>. There{' '}
        {r.actualCount === 1 ? 'was' : 'were'} <strong>{r.actualCount}</strong>. {outcome}
      </p>
      <ul className="hands">
        {Object.entries(r.hands).filter(([, d]) => d.length).map(([id, dice]) => (
          <li key={id}>
            <span className="hand-name">{nameOf(id)}</span>
            <span className="dice-row">{dice.map((d, i) => <Die key={i} face={d} hit={counts(r.bid.face, d, g.config.onesWild)} />)}</span>
          </li>
        ))}
      </ul>
      {g.phase === 'reveal' && <NextRound deadline={deadline} />}
    </div>
  )
}
