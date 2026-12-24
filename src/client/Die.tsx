import type { CSSProperties } from 'react'

const PIPS: number[][] = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]]
const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8]

/** `hit` marks a die that counts toward the bid; with `order` set it pops in turn during a reveal. */
export function Die({ face, hit, order }: { face: number; hit?: boolean; order?: number }) {
  return (
    <span
      className={`die${hit ? ' hit' : ''}${hit && order !== undefined ? ' pop' : ''}`} role="img" aria-label={`die ${face}`}
      style={order === undefined ? undefined : popStyle(order)}
    >
      {CELLS.map((i) => <i key={i} className={PIPS[face]!.includes(i) ? 'on' : ''} />)}
    </span>
  )
}

/** Delays the nth matching die, card or digit so a reveal counts up one at a time. */
export const popStyle = (order: number) => ({ '--order': order }) as CSSProperties

/** Numbers matches 0, 1, 2… across every hand in a reveal. */
export function counter() {
  let n = 0
  return (hit: boolean) => (hit ? n++ : 0)
}
