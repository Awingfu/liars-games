import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { GameType } from '../shared/constants'
import type { RoomView, ScoreView } from '../shared/protocol'
import { pct } from '../shared/odds'
import type { Run } from './App'
import { Character } from './Scene'
import type { Look } from './looks'

export function Countdown({ deadline, urgentAt = 5 }: { deadline: number; urgentAt?: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.ceil((deadline - now) / 1000))
  return <span className={`timer${s <= urgentAt ? ' urgent' : ''}`}>{s}s</span>
}

/**
 * Copy text, falling back to a hidden textarea when the async Clipboard API is
 * missing or refuses (e.g. the page was opened over plain http on a LAN IP).
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  ta.setSelectionRange(0, text.length)
  let ok = false
  try { ok = document.execCommand('copy') } catch {}
  ta.remove()
  return ok
}

/** Collapsible explainer for how bots play, shown wherever bots are in the room. */
export function BotTips({ game }: { game: GameType }) {
  if (game === 'mia')
    return (
      <details className="history bot-tips">
        <summary>🤖 How the bots play</summary>
        <ul>
          <li>Bots see only their own roll, after rolling. They never peek under the cup.</li>
          <li>They call when the announcement seems less likely than their chance of beating it.</li>
          <li>If their roll beats it they usually tell the truth; if not, they lie just above it.</li>
          <li>Against Mia they call only when they doubt it enough to risk losing 2 lives.</li>
          <li>
            <strong>Easy</strong> misjudges the odds and sometimes inflates a good roll. <strong>Normal</strong> takes
            each announcement at face value. <strong>Hard</strong> reads announcements: a minimal step looks like a
            lie and a big jump looks honest.
          </li>
          <li>
            <strong>Tip:</strong> against Hard, lie with a jump. It distrusts small steps.
          </li>
        </ul>
      </details>
    )
  return (
    <details className="history bot-tips">
      <summary>🤖 How the bots play</summary>
      <ul>
        <li>Bots see only their own {{ dice: 'dice', poker: 'cards', bill: 'bill' }[game]}, like you.</li>
        <li>
          {game !== 'poker'
            ? `They work out each bid's odds from their own ${game === 'dice' ? 'dice' : 'digits'} and treat everyone else's as random.`
            : 'They deal out the unseen cards at random hundreds of times and count how often each hand turns up.'}
        </li>
        <li>They make the smallest raise they think is likely enough, or call when that has better odds.</li>
        {game === 'dice' && <li>With "spot on" on, they use it when the exact count is the most likely result.</li>}
        <li>
          <strong>Easy</strong> misjudges the odds, bluffs often (about 1 in 3) and opens timidly.{' '}
          <strong>Normal</strong> plays the odds straight and bluffs about 1 in 7.{' '}
          <strong>Hard</strong> also reads your bids: it assumes you hold some of what you bid on, and bluffs about 1 in 10.
        </li>
        <li>
          <strong>Tip:</strong> Easy and Normal ignore what your bids say about your hand, so confident bluffs work.
          Hard assumes you hold what you bid on, so bidding on what you don't have can mislead it.
        </li>
      </ul>
    </details>
  )
}

/** Wins per player across every game played in this room. */
export function Scoreboard({ scores, you }: { scores: ScoreView[]; you: string }) {
  return (
    <div className="scoreboard">
      <h2>Scoreboard</h2>
      <table>
        <thead>
          <tr><th>Player</th><th className="num">Wins</th><th className="num">Games</th></tr>
        </thead>
        <tbody>
          {scores.map((s, i) => (
            <tr key={s.id} className={s.id === you ? 'you' : ''}>
              <td>{i === 0 && s.wins > 0 ? '🏆 ' : ''}{s.name}{s.id === you ? ' (you)' : ''}</td>
              <td className="num">{s.wins}</td>
              <td className="num">{s.games}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Top of a game table: the game, status text, and Leave. */
export function TableHead({ title, children, room, you, run }: { title: string; children: ReactNode; room: RoomView; you: string; run: Run }) {
  const watching = room.players.find((p) => p.id === you)?.spectator
  const ez = useEzMode()
  return (
    <header className="topbar">
      <div>
        <h1>{title}</h1>
        <div className="status">
          {children}
          {ez && <> · <span title="Everyone sees the odds that bids are true">EZ mode</span></>}
        </div>
      </div>
      <button
        className="small-btn"
        onClick={() => (watching || confirm('Leave and forfeit this game?')) && run({ t: 'room:leave' })}
      >
        Leave
      </button>
    </header>
  )
}

const CONFETTI = Array.from({ length: 18 }, (_, i) => i)

/** Winner, the room's scoreboard, and the host's way back to the lobby. */
export function GameOver({ winnerId, look, room, you, run }: { winnerId: string | null; look: Look | null; room: RoomView; you: string; run: Run }) {
  const name = displayName(room, winnerId)
  return (
    <div className="winner">
      <div className="confetti" aria-hidden="true">{CONFETTI.map((i) => <i key={i} />)}</div>
      {look && (
        <div className="champion">
          {/* The crown goes where a hat would. */}
          <Character look={/hat$/i.test(look.extra ?? '') ? { ...look, extra: 'none' } : look} mood="smug" />
          <svg className="crown" viewBox="0 0 60 36" aria-hidden="true"><path d="M4 34L0 6L16 18L30 0L44 18L60 6L56 34Z" fill="#ffc94a" /><path d="M5 27H55L56 34H4Z" fill="#d99a1c" /></svg>
        </div>
      )}
      <div className="winner-name">{winnerId === you ? 'You win!' : `${name} wins!`}</div>
      {room.hostId === you ? (
        <button className="primary" onClick={() => run({ t: 'game:backToLobby' })}>Back to lobby</button>
      ) : (
        <p className="muted">Waiting for the host to start another game…</p>
      )}
      {room.scores.length > 0 && <Scoreboard scores={room.scores} you={you} />}
    </div>
  )
}

/** A player's name. Bots' levels are shown on their plate at the table. */
export function displayName(room: RoomView, id: string | null): string {
  return room.players.find((p) => p.id === id)?.name ?? room.scores.find((s) => s.id === id)?.name ?? '?'
}

/** Hearts left, for games played with lives. */
export function Lives({ lives, of }: { lives: number; of: number }) {
  return (
    <div className="lives" aria-label={`${lives} of ${of} lives`}>
      {lives === 0 ? <span className="muted">out</span> : '❤️'.repeat(lives) + '🖤'.repeat(Math.max(0, of - lives))}
    </div>
  )
}

/** Whether the room has EZ mode on (a lobby setting, the same for everyone). Provided by App around the table. */
export const EzContext = createContext(false)
export const useEzMode = () => useContext(EzContext)

/** "Chance it's true: blind 34% · with your hand 61%". Omit `withHand` when you hold nothing relevant. */
export function OddsLine({ label = "Chance it's true", blind, withHand }: { label?: string; blind: number; withHand?: number }) {
  return (
    <div className="odds">
      {label}: <span title="Treating every die or card as unseen">blind <strong>{pct(blind)}</strong></span>
      {withHand !== undefined && (
        <> · <span title="Counting what you hold">with your hand <strong>{pct(withHand)}</strong></span></>
      )}
    </div>
  )
}
