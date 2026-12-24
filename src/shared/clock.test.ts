import { describe, expect, it } from 'vitest'
import { toLocalClock } from './clock'
import type { StateMsg } from './protocol'

const msg = (now: number, deadline: number | null) => ({ you: 'a', game: null, room: { now, deadline } }) as unknown as StateMsg

describe('toLocalClock', () => {
  it('keeps the time left whatever the device clock says', () => {
    for (const local of [1_000_000, 1_010_000, 990_000])
      expect(toLocalClock(msg(1_000_000, 1_030_000), local).room!.deadline! - local).toBe(30_000)
  })

  it('leaves messages without a deadline alone', () => {
    const none = msg(1, null)
    expect(toLocalClock(none, 99)).toBe(none)
    const noRoom: StateMsg = { you: 'a', room: null, game: null }
    expect(toLocalClock(noRoom, 99)).toBe(noRoom)
  })
})
