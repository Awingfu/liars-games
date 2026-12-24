import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Extra, Look } from './looks'

export type Mood = 'calm' | 'caught' | 'smug' | 'sad'

const EXTRAS: Record<Extra, ReactNode> = {
  none: null,
  glasses: (
    <g fill="#ffffff30" stroke="#2a1410" strokeWidth="4.5">
      <circle cx="38" cy="49" r="17" /><circle cx="72" cy="49" r="17" /><path d="M21 46L9 42M89 46L101 42" strokeLinecap="round" />
    </g>
  ),
  eyepatch: (
    <g fill="#2a1410">
      <path d="M12 30L100 44" stroke="#2a1410" strokeWidth="4" /><path d="M56 33H89Q90 66 72 66Q55 66 56 33Z" />
    </g>
  ),
  bowTie: (
    <g fill="#d42f22" stroke="#7c120d" strokeWidth="2.5" strokeLinejoin="round">
      <path d="M55 107L31 96V120ZM55 107L79 96V120Z" /><circle cx="55" cy="107" r="6" />
    </g>
  ),
  topHat: (
    <g>
      <path d="M33 20L30-22Q55-30 80-22L77 20Z" fill="#2b2a3d" /><path d="M32 6Q55 12 78 6L77 20H33Z" fill="#d42f22" />
      <ellipse cx="55" cy="20" rx="39" ry="7" fill="#3c3a55" />
    </g>
  ),
  partyHat: (
    <g>
      <path d="M31 22Q55 32 79 22L55-32Z" fill="#3d7bff" /><path d="M39 5L73 9L66-7L45-9Z" fill="#ffc94a" /><circle cx="55" cy="-32" r="8" fill="#ff8fa3" />
    </g>
  ),
}

/** One of the cast. Caught liars grow a nose; a wrong caller sheds a tear. `flip` turns them to face right. */
export function Character({ look, mood = 'calm', flip }: { look: Look; mood?: Mood; flip?: boolean }) {
  const ink = '#2a1410'
  return (
    <svg className="character" viewBox="0 0 110 150" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}>
      <path d={look.body} fill={look.color} />
      <ellipse cx="55" cy="146" rx="42" ry="40" fill={look.shade} opacity=".55" />
      {mood === 'smug' ? (
        <path d="M27 52Q39 36 51 52M59 52Q71 36 83 52" fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round" />
      ) : (
        <g className="eyes">
          <ellipse cx="39" cy="48" rx="13" ry="15" fill="#fff" />
          <ellipse cx="71" cy="48" rx="13" ry="15" fill="#fff" />
          <circle cx="35" cy={mood === 'sad' ? 56 : 51} r="6" fill={ink} />
          <circle cx="67" cy={mood === 'sad' ? 56 : 51} r="6" fill={ink} />
        </g>
      )}
      {look.extra && EXTRAS[look.extra]}
      {mood === 'caught' ? (
        <>
          <path d="M22 28L47 35M88 28L63 35" stroke={ink} strokeWidth="5" strokeLinecap="round" />
          <ellipse cx="56" cy="90" rx="9" ry="7" fill={ink} />
          <g className="nose">
            <path d="M60 58L-66 53Q-78 64-66 75L60 76Z" fill={look.shade} />
            <path d="M60 58L-66 53Q-72 56-73 60L60 65Z" fill="#fff" opacity=".35" />
          </g>
        </>
      ) : (
        <>
          <ellipse cx="53" cy="66" rx="9" ry="7" fill={look.shade} />
          {mood === 'sad' && (
            <>
              <path d="M22 35L46 25M88 35L64 25" stroke={ink} strokeWidth="5" strokeLinecap="round" />
              <path className="tear" d="M80 62Q89 76 80 79Q71 76 80 62Z" fill="#8fdcff" stroke="#2f8fc0" strokeWidth="1.5" />
            </>
          )}
          <path d={{ smug: 'M36 79Q54 102 72 78', sad: 'M39 92Q54 74 69 92', calm: 'M40 81Q54 92 68 80' }[mood]} fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}

export interface Seat {
  id: string
  look: Look
  mood?: Mood
  className?: string
  /** What sits on the felt in front of them. */
  plate?: ReactNode
}

function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

/**
 * The room: people sit around the far side of a round table and you look across it. The table's far edge is an
 * ellipse, `rx` (% of width) by `ry` px, with its highest point `top` px down; seats follow that curve.
 */
export function Scene({ seats, dock, className = '', children }: { seats: Seat[]; dock?: ReactNode; className?: string; children?: ReactNode }) {
  const wide = useMedia('(min-width: 800px)')
  const short = useMedia('(max-height: 740px)')
  const n = seats.length
  const g = wide
    ? { rx: 50, ry: short ? 300 : 380, top: short ? 176 : 232, size: short ? 112 : 146, span: Math.min(75, (n - 1) * 22) }
    : { rx: 64, ry: 230, top: short ? 150 : 198, size: (n <= 3 ? 112 : n <= 5 ? 90 : 74) * (short ? 0.76 : 1), span: Math.min(85, (n - 1) * 33) }
  const gap = n > 1 ? g.span / (n - 1) : 40
  const placed = seats.map((s, i) => {
    const x = 50 - g.span / 2 + (n > 1 ? gap * i : 0)
    return { ...s, x, y: g.top + g.ry * (1 - Math.sqrt(1 - ((x - 50) / g.rx) ** 2)) }
  })
  const vars = { '--top': `${g.top}px`, '--rx': `${g.rx}%`, '--ry': `${g.ry}px`, '--size': `${g.size}px`, '--gap': `${gap}%` } as CSSProperties

  return (
    <div className={`scene${n > 3 ? ' crowded' : ''} ${className}`} style={vars}>
      <svg className="lamp" viewBox="0 0 300 300" aria-hidden="true">
        <path d="M118 56H182L290 300H10Z" fill="#ffdc8a" opacity=".13" />
        <path d="M150 0V26" stroke="#1d0a0a" strokeWidth="4" />
        <ellipse cx="150" cy="56" rx="22" ry="9" fill="#fff0b8" />
        <path d="M104 56Q110 24 150 24Q190 24 196 56Z" fill="#1f7a4d" />
        <path d="M104 56Q110 24 150 24Q128 30 124 56Z" fill="#46a877" />
      </svg>
      <div className="people" aria-hidden="true">
        {placed.map((s) => (
          <div key={s.id} className={`person ${s.className ?? ''} ${s.mood ?? ''}`} style={{ left: `${s.x}%`, top: s.y }}>
            <Character look={s.look} mood={s.mood} flip={s.x < 50} />
          </div>
        ))}
      </div>
      <div className="tabletop" />
      <ul className="plates">
        {placed.map((s) => s.plate && (
          <li key={s.id} className={`plate ${s.className ?? ''}`} style={{ left: `${s.x}%`, top: s.y, maxWidth: `${2 * Math.min(s.x, 100 - s.x)}%` }}>{s.plate}</li>
        ))}
      </ul>
      <div className="felt">{children}</div>
      {dock && <div className="dock">{dock}</div>}
    </div>
  )
}
