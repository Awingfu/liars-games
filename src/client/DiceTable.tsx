import { isLegalRaise, type Bid, type DiceView, type RoundResult } from '../shared/games/liarsDice'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { BigCount, CountControls, CountOdds } from './CountBid'
import { Die, counter } from './Die'
import { GameTable, Hand, callMoods, type Verdict } from './GameTable'
import { displayName } from './common'

const FACES = [1, 2, 3, 4, 5, 6]
const bidText = (b: Bid) => `${b.qty} × ${b.face}s`
const counts = (face: number, die: number, onesWild: boolean) => die === face || (onesWild && face !== 1 && die === 1)

export function DiceTable({ state, room, run }: { state: StateMsg; room: RoomView; run: Run }) {
  const g = state.game as DiceView
  const nameOf = (id: string | null) => displayName(room, id)
  const me = g.players.find((p) => p.id === state.you)

  return (
    <GameTable
      game="dice" state={state} room={room} run={run} view={g}
      head={<>Round {g.round} · {g.totalDice} dice</>}
      seat={(p) => ({
        out: p.diceCount === 0,
        body: (
          <div className="seat-items" aria-label={`${p.diceCount} dice`}>
            {p.diceCount === 0 ? <span className="muted">out</span> : Array.from({ length: p.diceCount }, (_, i) => <span key={i} className="pip" />)}
          </div>
        ),
      })}
      bid={g.bid} bidText={bidText} bidBig={(b) => <BigCount bid={b} />}
      bidVerb={['says there are', 'say there are']} opening={['open the bidding', 'opens the bidding']}
      odds={g.bid && <CountOdds view={g} you={state.you} bid={g.bid} />}
      verdict={g.lastResult && verdict(g.lastResult, g, nameOf, state.you)}
      hand={me?.dice?.length ? me.dice.map((d, i) => <Die key={i} face={d} hit={!!g.bid && counts(g.bid.face, d, g.config.onesWild)} />) : null}
    >
      {g.turnPlayerId === state.you && (
        <CountControls
          bid={g.bid} total={g.totalDice} faces={FACES} faceNode={(f) => <Die face={f} />} bidText={bidText}
          legalRaise={(prev, next) => isLegalRaise(prev, next, g.config.onesWild)}
          odds={(b) => <CountOdds view={g} you={state.you} bid={b} label="Chance your bid is true" />}
          liarTitle="The bid is too high. If you're right the bidder loses a die; if not, you do" run={run}
          extra={g.config.spotOn && (
            <button className="spot-on" aria-label="Spot on" title="The bid is exactly right. Get a die back if so, lose one if not" onClick={() => run({ t: 'game:action', action: { type: 'spotOn' } })}>Spot on</button>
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

function verdict(r: RoundResult, g: DiceView, nameOf: (id: string) => string, you: string): Verdict {
  const who = (id: string) => (id === you ? 'You' : nameOf(id))
  const outcome = r.gainerId
    ? `${who(r.gainerId)} ${r.gainerId === you ? 'gain' : 'gains'} a die!`
    : r.loserId
      ? `${who(r.loserId)} ${r.loserId === you ? 'lose' : 'loses'} a die.`
      : 'Exactly right!'
  const lied = r.actualCount < r.bid.qty
  const exact = r.actualCount === r.bid.qty
  const next = counter()

  return {
    ...(r.kind === 'spotOn'
      ? { word: exact ? 'Spot on!' : 'Not quite!', tone: exact ? 'good' : 'bad', moods: { [r.callerId]: exact ? 'smug' : 'sad' } }
      : { word: lied ? 'Liar!' : "It's true!", tone: lied ? 'bad' : 'good', moods: callMoods(lied, r.bid.by, r.callerId) }),
    text: (
      <>
        {who(r.callerId)} called {r.kind === 'call' ? 'Liar' : 'Spot on'} on {r.bid.by === you ? 'your' : `${nameOf(r.bid.by)}'s`} {bidText(r.bid)}.<br />
        There {r.actualCount === 1 ? 'was' : 'were'} <strong>{r.actualCount}</strong>. {outcome}
      </>
    ),
    hands: Object.entries(r.hands).filter(([, d]) => d.length).map(([id, dice]) => (
      <Hand key={id} name={nameOf(id)}>
        {dice.map((d, i) => {
          const hit = counts(r.bid.face, d, g.config.onesWild)
          return <Die key={i} face={d} hit={hit} order={next(hit)} />
        })}
      </Hand>
    )),
  }
}
