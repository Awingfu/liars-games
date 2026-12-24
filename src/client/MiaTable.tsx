import { useEffect, useState } from 'react'
import { MIA, MIA_VALUES, describeMia, miaDice, miaRank, nextAbove, type MiaAction, type MiaResult, type MiaView } from '../shared/games/mia'
import type { RoomView, StateMsg } from '../shared/protocol'
import type { Run } from './App'
import { miaOdds } from '../shared/odds'
import { Die } from './Die'
import { GameTable, callMoods, type Verdict } from './GameTable'
import { Lives, OddsLine, displayName, useEzMode } from './common'

function Dice({ value }: { value: number }) {
  const [a, b] = miaDice(value)
  return <span className="mia-dice" aria-label={`dice ${a} and ${b}`}><Die face={a} /><Die face={b} /></span>
}

const label = (v: number) => (v === MIA ? 'Mia (2-1)' : describeMia(v))

export function MiaTable({ state, room, run }: { state: StateMsg; room: RoomView; run: Run }) {
  const g = state.game as MiaView
  const nameOf = (id: string | null) => displayName(room, id)
  const myTurn = g.turnPlayerId === state.you
  const alive = g.players.filter((p) => p.lives > 0).length

  return (
    <GameTable
      game="mia" state={state} room={room} run={run} view={g}
      head={<>Round {g.round} · {alive} left in</>}
      seat={(p) => ({ out: p.lives === 0, body: <Lives lives={p.lives} of={g.config.lives} /> })}
      bid={g.claim} bidText={(c) => label(c.value)} bidShort={(c) => (c.value === MIA ? 'Mia' : miaDice(c.value).join('-'))}
      bidBig={(c) => <><Dice value={c.value} /><span className="bid-words">{label(c.value)}</span></>}
      bidVerb={['announces', 'announce']} opening={['roll first', 'rolls first']}
      odds={g.claim && <MiaOdds value={g.claim.value} />}
      waiting={g.hasRolled ? <>{nameOf(g.turnPlayerId)} rolled and is deciding what to announce</> : undefined}
      historyLabel="Announcements"
      verdict={g.lastResult && verdict(g.lastResult, nameOf, state.you)}
    >
      {myTurn && <Controls view={g} run={run} />}
    </GameTable>
  )
}

function Controls({ view: g, run }: { view: MiaView; run: Run }) {
  const act = (action: MiaAction) => run({ t: 'game:action', action })

  if (g.rolled === null) {
    if (!g.claim)
      return (
        <div className="controls">
          <div className="actions"><button className="primary" onClick={() => act({ type: 'roll' })}>Roll the dice</button></div>
        </div>
      )
    if (g.claim.value === MIA)
      return (
        <div className="controls">
          <p className="center">Nothing beats Mia. Do you believe it?</p>
          <div className="actions">
            <button className="primary" onClick={() => act({ type: 'giveUp' })}>Give up (lose 1 life)</button>
            <button className="danger" onClick={() => act({ type: 'call' })}>Liar! (lose 2 if it's real)</button>
          </div>
        </div>
      )
    return (
      <div className="controls">
        <p className="center">Believe {describeMia(g.claim.value)}? Then roll and beat it.</p>
        <div className="actions">
          <button className="primary" onClick={() => act({ type: 'roll' })}>Believe &amp; roll</button>
          <button className="danger" onClick={() => act({ type: 'call' })}>Liar!</button>
        </div>
      </div>
    )
  }

  return <Announce rolled={g.rolled} claim={g.claim?.value ?? null} act={act} />
}

function Announce({ rolled, claim, act }: { rolled: number; claim: number | null; act: (a: { type: 'claim'; value: number }) => void }) {
  const beats = claim === null || miaRank(rolled) > miaRank(claim)
  const options = MIA_VALUES.filter((v) => claim === null || miaRank(v) > miaRank(claim))
  const [pick, setPick] = useState(beats ? rolled : nextAbove(claim)!)
  useEffect(() => setPick(beats ? rolled : nextAbove(claim)!), [rolled, claim, beats])

  return (
    <div className="controls">
      <div className="rolled" key={rolled}>
        <span className="muted">You rolled</span>
        <Dice value={rolled} />
        <div>{label(rolled)} {beats ? <span className="ok">· beats it</span> : <span className="warn">· not enough, so bluff</span>}</div>
      </div>
      <div className="mia-values">
        {options.map((v) => (
          <button key={v} className={`${pick === v ? 'selected' : ''}${v === rolled ? ' truth' : ''}`} onClick={() => setPick(v)}>
            {v === MIA ? 'Mia' : v}
          </button>
        ))}
      </div>
      <MiaOdds value={pick} label="Chance a fair roll is at least this" />
      <div className="actions">
        <button className="primary" onClick={() => act({ type: 'claim', value: pick })}>
          Announce {label(pick)}{pick === rolled ? ' (true)' : ''}
        </button>
      </div>
    </div>
  )
}

/** EZ mode odds in Mia: nobody holds anything when judging a claim, so only the fair-roll chance applies. */
function MiaOdds({ value, label = 'Chance a fair roll is at least this' }: { value: number; label?: string }) {
  const ez = useEzMode()
  return ez ? <OddsLine label={label} blind={miaOdds(value)} /> : null
}

function verdict(r: MiaResult, nameOf: (id: string) => string, you: string): Verdict {
  const who = (id: string) => (id === you ? 'You' : nameOf(id))
  const whose = (id: string) => (id === you ? 'your' : `${nameOf(id)}'s`)
  const lose = (id: string) => (id === you ? 'lose' : 'loses')
  const lives = r.livesLost === 1 ? 'a life' : `${r.livesLost} lives`
  const out = r.eliminatedId && <> {who(r.eliminatedId)} {r.eliminatedId === you ? 'are' : 'is'} out!</>
  if (r.actual === null)
    return {
      word: 'Gave up!', tone: 'flat', moods: callMoods(false, r.claim.by, r.callerId),
      text: <>{who(r.callerId)} gave up against {whose(r.claim.by)} Mia and {lose(r.callerId)} a life.{out}</>,
    }
  const lied = miaRank(r.actual) < miaRank(r.claim.value)
  return {
    word: lied ? 'Liar!' : "It's true!", tone: lied ? 'bad' : 'good', moods: callMoods(lied, r.claim.by, r.callerId),
    text: (
      <>
        {who(r.callerId)} called Liar on {whose(r.claim.by)} {label(r.claim.value)}.<br />
        It was <strong>{label(r.actual)}</strong>. {who(r.loserId)} {lose(r.loserId)} {lives}.{out}
      </>
    ),
    hands: <li className="under-cup"><Dice value={r.actual} /></li>,
  }
}
