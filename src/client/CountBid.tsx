import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Bid } from '../shared/games/liarsDice'
import type { CountView } from '../shared/games/liarsDiceBot'
import { diceOdds } from '../shared/odds'
import type { Run } from './App'
import { OddsLine, useEzMode } from './common'

interface Props {
  bid: Bid | null
  /** Most that can be bid: everything in play. */
  total: number
  faces: readonly number[]
  faceText: (face: number) => string
  bidText: (b: Bid) => string
  legalRaise: (prev: Bid | null, next: Bid) => boolean
  odds: (b: Bid) => ReactNode
  liarTitle: string
  run: Run
  className?: string
  /** Extra buttons once there's a bid to respond to. */
  extra?: ReactNode
  /** Small print under the buttons. */
  children?: ReactNode
}

/** Bid picker for "how many of this" games: a quantity, a face, and Liar. */
export function CountControls({ bid, total, faces, faceText, bidText, legalRaise, odds, liarTitle, run, className = '', extra, children }: Props) {
  const legal = (b: Bid) => b.qty >= 1 && b.qty <= total && legalRaise(bid, b)
  // Smallest legal raise. Depend on primitives: every server update sends a fresh `bid` object.
  const initial = useMemo(() => {
    for (let qty = 1; qty <= total; qty++) for (const face of faces) if (legal({ qty, face })) return { qty, face }
    return null
  }, [bid?.qty, bid?.face, total])
  const [qty, setQty] = useState(initial?.qty ?? 1)
  const [face, setFace] = useState(initial?.face ?? faces[1]!)
  useEffect(() => {
    if (initial) { setQty(initial.qty); setFace(initial.face) }
  }, [initial])
  const mine = { qty, face }

  return (
    <div className="card controls">
      <div className="row">
        <span>Quantity</span>
        <button className="step" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
        <span className="qty">{qty}</span>
        <button className="step" onClick={() => setQty((q) => Math.min(total, q + 1))}>+</button>
      </div>
      <div className={`faces${className && ` ${className}`}`}>
        {faces.map((f) => (
          <button key={f} className={`face${face === f ? ' selected' : ''}`} disabled={!legal({ qty, face: f })} onClick={() => setFace(f)}>
            {faceText(f)}
          </button>
        ))}
      </div>
      {legal(mine) && odds(mine)}
      <div className="row actions">
        <button className="primary" disabled={!legal(mine)} onClick={() => run({ t: 'game:action', action: { type: 'bid', qty, face } })}>
          Bid {bidText(mine)}
        </button>
        {bid && (
          <>
            <button className="danger" aria-label="Liar!" title={liarTitle} onClick={() => run({ t: 'game:action', action: { type: 'call' } })}>Liar!</button>
            {extra}
          </>
        )}
      </div>
      {children}
    </div>
  )
}

/** EZ mode odds for a count bid: blind, and counting your own hand if you're playing. */
export function CountOdds({ view, you, bid, label }: { view: CountView; you: string; bid: Bid; label?: string }) {
  const ez = useEzMode()
  if (!ez) return null
  const playing = !!view.players.find((p) => p.id === you)?.dice?.length
  return <OddsLine label={label} blind={diceOdds(view, you, bid, false)} withHand={playing ? diceOdds(view, you, bid, true) : undefined} />
}
