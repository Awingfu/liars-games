import { useEffect, useRef, useState } from 'react'
import { GAME_NAMES, GAME_TYPES, MAX_PLAYERS } from '../shared/constants'
// Types only: a value import from protocol.ts would pull zod into the bundle.
import type { ClientMsg, LookChoice, RoomSettings, RoomView, StateMsg } from '../shared/protocol'
import { BillTable } from './BillTable'
import { DiceTable } from './DiceTable'
import { MiaTable } from './MiaTable'
import { PokerTable } from './PokerTable'
import { BotTips, EzContext, Scoreboard, copyText } from './common'
import { BOT_LEVELS, type BotLevel } from '../shared/games/botStyle'
import { decksFor } from '../shared/games/liarsPoker'
import { send, useServerState } from './socket'
import { Scene } from './Scene'
import { CharacterPicker } from './CharacterPicker'
import { HUMAN_LOOKS, castLooks, parseChoice } from './looks'

export type Run = (msg: ClientMsg) => Promise<boolean>

const NAME_KEY = 'liars.name'
const savedName = () => { try { return localStorage.getItem(NAME_KEY) ?? '' } catch { return '' } }
const saveName = (n: string) => { try { localStorage.setItem(NAME_KEY, n) } catch {} }

const LOOK_KEY = 'liars.look'
const savedLook = () => { try { return parseChoice(localStorage.getItem(LOOK_KEY)) } catch { return null } }
const saveLook = (l: LookChoice) => { try { localStorage.setItem(LOOK_KEY, JSON.stringify(l)) } catch {} }

export function App() {
  const { state, connected } = useServerState()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!error) return
    const t = setTimeout(() => setError(null), 3500)
    return () => clearTimeout(t)
  }, [error])

  // Keep ?room=CODE in the URL while in a room; drop it after leaving one.
  const wasInRoom = useRef(false)
  const code = state?.room?.code
  useEffect(() => {
    const url = new URL(location.href)
    if (code) url.searchParams.set('room', code)
    else if (wasInRoom.current) url.searchParams.delete('room')
    wasInRoom.current = !!code
    history.replaceState(null, '', url)
  }, [code])

  const run: Run = async (msg) => {
    const r = await send(msg)
    if (!r.ok) setError(r.error)
    return r.ok
  }

  return (
    <div className="app">
      {!connected && state && <span className="badge warn reconnecting" role="status">Reconnecting…</span>}
      {!state ? (
        <p className="connecting">Connecting…</p>
      ) : !state.room ? (
        <Home run={run} />
      ) : state.room.status === 'lobby' ? (
        <Lobby state={state} room={state.room} run={run} />
      ) : (
        <EzContext.Provider value={state.room.settings.ezMode}>
          {state.game?.game === 'poker' ? (
            <PokerTable state={state} room={state.room} run={run} />
          ) : state.game?.game === 'mia' ? (
            <MiaTable state={state} room={state.room} run={run} />
          ) : state.game?.game === 'bill' ? (
            <BillTable state={state} room={state.room} run={run} />
          ) : (
            <DiceTable state={state} room={state.room} run={run} />
          )}
        </EzContext.Provider>
      )}
      {error && <div className="toast" role="alert">{error}</div>}
    </div>
  )
}

const HOME_CAST = [2, 3, 4, 5, 1].map((i) => ({ id: String(i), look: HUMAN_LOOKS[i]!, mood: i === 1 ? 'caught' as const : 'calm' as const }))

function Home({ run }: { run: Run }) {
  const [name, setName] = useState(savedName)
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room') ?? '')
  const valid = name.trim().length > 0

  const go = async (msg: ClientMsg) => {
    saveName(name.trim())
    const look = savedLook()
    if ((await run(msg)) && look) run({ t: 'room:look', look })
  }

  const form = (
    <div className="home-form">
      <label>
        Your name
        <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" autoFocus />
      </label>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid && code.length === 5) go({ t: 'room:join', code, name })
        }}
      >
        <input
          className="code-input"
          value={code}
          maxLength={5}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ROOM CODE"
        />
        <button disabled={!valid || code.length !== 5}>Join</button>
      </form>
      <div className="divider">or</div>
      <button className="primary" disabled={!valid} onClick={() => go({ t: 'room:create', name })}>
        Create a private room
      </button>
    </div>
  )

  return (
    <Scene seats={HOME_CAST} dock={form} className="home">
      <h1 className="logo">Liar's Games</h1>
      <p className="tagline">Dice, cards and dollar bills. Bluff your friends, or call them out.</p>
    </Scene>
  )
}

function Lobby({ state, room, run }: { state: StateMsg; room: RoomView; run: Run }) {
  const isHost = room.hostId === state.you
  const me = room.players.find((p) => p.id === state.you)
  const seated = room.players.filter((p) => !p.spectator)
  const watchers = room.players.filter((p) => p.spectator)
  // Same rule as the server: anyone away and not ready sits this game out.
  const playing = seated.filter((p) => p.id === room.hostId || p.connected || p.ready)
  const canStart = playing.length >= 2 && playing.every((p) => p.id === room.hostId || p.ready)
  const link = `${location.origin}${location.pathname}?room=${room.code}`
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle')
  const linkRef = useRef<HTMLInputElement>(null)

  const update = (patch: Partial<RoomSettings>) => run({ t: 'room:settings', settings: { ...room.settings, ...patch } })
  const { dice, poker } = room.settings
  const cast = castLooks(room.players)
  const seats = seated.map((p) => ({
    id: p.id,
    look: cast.get(p.id)!,
    className: p.connected ? '' : 'away',
    plate: (
      <>
        <div className="seat-name" title={p.name}>{p.id === state.you ? 'You' : p.name}</div>
        <div className={`seat-ready${p.bot || p.ready || p.id === room.hostId ? ' yes' : ''}`}>
          {!p.connected ? 'away' : p.id === room.hostId ? 'host' : p.bot || p.ready ? 'ready' : 'not yet'}
        </div>
      </>
    ),
  }))

  return (
    <div className="lobby">
      <header className="topbar">
        <div><h1>{GAME_NAMES[room.settings.game]}</h1><div className="status">Lobby</div></div>
        <button className="small-btn" onClick={() => run({ t: 'room:leave' })}>Leave</button>
      </header>
      <Scene seats={seats}>
        <div className="room-code">
          <span>Room code</span>
          <strong>{room.code}</strong>
          <button
            className="primary"
            onClick={async () => {
              const ok = await copyText(link)
              setCopied(ok ? 'ok' : 'fail')
              if (!ok) linkRef.current?.select()
              setTimeout(() => setCopied('idle'), 2000)
            }}
          >
            {copied === 'ok' ? 'Copied!' : copied === 'fail' ? 'Copy it below ↓' : 'Copy invite link'}
          </button>
        </div>
        <input
          ref={linkRef}
          className="invite-link"
          readOnly
          value={link}
          aria-label="Invite link"
          onFocus={(e) => e.currentTarget.select()}
        />
      </Scene>

      <div className="lobby-panels">
      <div className="card">
        <CharacterPicker look={cast.get(state.you)!} onChange={(look) => { saveLook(look); run({ t: 'room:look', look }) }} />
        <h2>Players</h2>
        <ul className="players">
          {seated.map((p) => (
            <li key={p.id} className={p.connected ? '' : 'away'}>
              <span>
                {p.name}
                {p.id === state.you && <span className="muted"> (you)</span>}
              </span>
              <span className="muted">
                {p.bot && !isHost && `🤖 ${p.bot} bot`}
                {p.bot && isHost && (
                  <select
                    className="bot-level" aria-label={`${p.name} difficulty`} value={p.bot}
                    onChange={(e) => run({ t: 'room:botLevel', id: p.id, level: e.target.value as BotLevel })}
                  >
                    {BOT_LEVELS.map((l) => <option key={l} value={l}>🤖 {l}</option>)}
                  </select>
                )}
                {p.bot ? '' : p.id === room.hostId ? '👑 host' : p.ready ? '✅ ready' : 'not ready'}
                {!p.connected && ' · away'}
                {p.bot && isHost && (
                  <button className="remove-bot" aria-label={`Remove ${p.name}`} onClick={() => run({ t: 'room:removeBot', id: p.id })}>
                    ✕
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {watchers.length > 0 && (
          <p className="muted small watchers">
            Watching: {watchers.map((p) => p.name + (p.id === state.you ? ' (you)' : '')).join(', ')}
          </p>
        )}
        {isHost && (
          <button className="add-bot" disabled={seated.length >= MAX_PLAYERS} onClick={() => run({ t: 'room:addBot', level: 'normal' })}>
            + Add bot
          </button>
        )}
        {room.players.some((p) => p.bot) && <BotTips game={room.settings.game} />}
        {room.scores.length > 0 && <Scoreboard scores={room.scores} you={state.you} />}
      </div>

      <div className="card">
        <h2>Settings</h2>
        <fieldset disabled={!isHost} className="settings">
          <div className="segmented" role="radiogroup" aria-label="Game">
            {GAME_TYPES.map((t) => (
              <button
                key={t} type="button" role="radio" aria-checked={room.settings.game === t}
                className={room.settings.game === t ? 'selected' : ''}
                onClick={() => update({ game: t })}
              >
                {GAME_NAMES[t]}
              </button>
            ))}
          </div>
          {room.settings.game === 'mia' ? (
            <>
              <LivesSelect value={room.settings.mia.lives} onChange={(lives) => update({ mia: { lives } })} />
              <TimerSelect value={room.settings.turnSeconds} onChange={(turnSeconds) => update({ turnSeconds })} />
              <div className="option">
                <p className="hint flush">
                  Roll two dice in secret and announce something higher than the last announcement, true or not.
                  The next player believes it and rolls to beat it, or calls Liar. Whoever's wrong loses a life.
                  Low to high: 31, 32, 41 … 65, then pairs 1-1 … 6-6, then Mia (2-1). Against Mia you can give up
                  (lose 1) or call, but calling a real Mia costs 2.
                </p>
              </div>
            </>
          ) : room.settings.game === 'bill' ? (
            <>
              <LivesSelect value={room.settings.bill.lives} onChange={(lives) => update({ bill: { lives } })} />
              <TimerSelect value={room.settings.turnSeconds} onChange={(turnSeconds) => update({ turnSeconds })} />
              <div className="option">
                <p className="hint flush">
                  Everyone gets a bill with 8 random digits. Bid how many of a digit there are across all the bills, like
                  "four 7s". Each bid needs more digits, or the same number of a higher digit (0 is lowest, 9 highest).
                  Think it's too high? Call Liar. Whoever's wrong loses a life, then everyone gets a new bill.
                </p>
              </div>
            </>
          ) : room.settings.game === 'dice' ? (
            <>
              <label>
                Starting dice
                <select
                  value={dice.startingDice}
                  onChange={(e) => update({ dice: { ...dice, startingDice: Number(e.target.value) } })}
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <TimerSelect value={room.settings.turnSeconds} onChange={(turnSeconds) => update({ turnSeconds })} />
              <div className="option">
                <label className="check">
                  <input type="checkbox" checked={dice.onesWild} onChange={(e) => update({ dice: { ...dice, onesWild: e.target.checked } })} />
                  1s are wild
                </label>
                <p className="hint">
                  1s count toward every bid, so "five 4s" counts all 4s <em>and</em> 1s. A bid on 1s counts only 1s.
                  You can't open on 1s. Switching to 1s needs at least half the quantity, rounded up (6×4s → 3×1s);
                  switching back needs double plus one (3×1s → 7×anything).
                </p>
              </div>
              <div className="option">
                <label className="check">
                  <input type="checkbox" checked={dice.spotOn} onChange={(e) => update({ dice: { ...dice, spotOn: e.target.checked } })} />
                  Allow "spot on" calls
                </label>
                <p className="hint">
                  Instead of calling Liar, claim the current bid is <em>exactly</em> right. If it is, you get a die back
                  (up to the starting number). If not, you lose one.
                </p>
              </div>
            </>
          ) : (
            <>
              <label>
                Starting cards
                <select
                  value={poker.startingCards}
                  onChange={(e) => update({ poker: { ...poker, startingCards: Number(e.target.value) } })}
                >
                  {[1, 2, 3, 4, 5].filter((n) => n <= poker.maxCards).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label>
                Out after
                <select
                  value={poker.maxCards}
                  onChange={(e) => {
                    const maxCards = Number(e.target.value)
                    update({ poker: { maxCards, startingCards: Math.min(poker.startingCards, maxCards) } })
                  }}
                >
                  {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>more than {n} cards</option>)}
                </select>
              </label>
              <TimerSelect value={room.settings.turnSeconds} onChange={(turnSeconds) => update({ turnSeconds })} />
              {decksFor(seated.length, poker.maxCards) > 1 && (
                <div className="option">
                  <p className="hint flush two-decks-note">
                    🂠🂠 <strong>2 decks in play.</strong> {seated.length} players × up to {poker.maxCards} cards ={' '}
                    {seated.length * poker.maxCards}, more than 52, so two decks are shuffled together. Duplicates
                    like two A♠ can turn up and they count: two A♠ make a pair of aces.
                  </p>
                </div>
              )}
            </>
          )}
          <div className="option">
            <label className="check">
              <input type="checkbox" checked={room.settings.shuffleSeats} onChange={(e) => update({ shuffleSeats: e.target.checked })} />
              Shuffle seating order
            </label>
            <p className="hint">Randomize seats at the start instead of using join order.</p>
          </div>
          <div className="option">
            <label className="check">
              <input type="checkbox" checked={room.settings.ezMode} onChange={(e) => update({ ezMode: e.target.checked })} />
              EZ mode: show odds to everyone
            </label>
            <p className="hint">
              {room.settings.game === 'mia'
                ? "Everyone sees the chance a fair roll reaches the current announcement and the one they're about to make."
                : "Everyone sees how likely the current bid and the one they're building are to be true, both blind and counting their own hand."}
            </p>
          </div>
        </fieldset>
        {!isHost && <p className="muted small">Only the host can change settings.</p>}
      </div>
      </div>

      <div className="lobby-actions">
        {me?.spectator ? (
          <button className="primary" disabled={seated.length >= MAX_PLAYERS} onClick={() => run({ t: 'room:spectate', spectator: false })}>
            {seated.length >= MAX_PLAYERS ? 'No free seats' : 'Take a seat'}
          </button>
        ) : (
          <button onClick={() => run({ t: 'room:spectate', spectator: true })}>Just watch</button>
        )}
        {me?.spectator && !isHost ? null : isHost ? (
          <button className="primary" disabled={!canStart} onClick={() => run({ t: 'game:start' })}>
            {playing.length < 2 ? 'Waiting for players…' : canStart ? 'Start game' : 'Waiting for ready…'}
          </button>
        ) : (
          <button className="primary" onClick={() => run({ t: 'room:ready', ready: !me?.ready })}>
            {me?.ready ? 'Not ready' : "I'm ready"}
          </button>
        )}
      </div>
    </div>
  )
}

function LivesSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label>
      Lives
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  )
}

function TimerSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label>
      Turn timer
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {[0, 20, 30, 45, 60, 90].map((s) => (
          <option key={s} value={s}>{s ? `${s}s` : 'Off'}</option>
        ))}
      </select>
    </label>
  )
}
