import { describe, expect, it } from 'vitest'
import { seededRng } from '../engine'
import { diceOdds } from '../odds'
import { BOT_LEVELS } from './botStyle'
import { BILL_LENGTH, dollarBill as E, type BillState } from './dollarBill'
import { billAsDice, billBotAction } from './dollarBillBot'

const rng = seededRng(7)

/** Bidding-phase state with fixed bills; seat 0 starts. */
function make(bills: string[], lives = 3): BillState {
  const s = E.init(bills.map((_, i) => `p${i}`), { lives }, rng)
  return { ...s, turn: 0, players: s.players.map((p, i) => ({ ...p, digits: [...bills[i]!].map(Number) })) }
}
function ok(r: ReturnType<typeof E.apply>): BillState {
  if (!r.ok) throw new Error(r.error)
  return r.value
}
const bid = (s: BillState, id: string, qty: number, face: number) => E.apply(s, id, { type: 'bid', qty, face }, rng)
const lives = (s: BillState) => s.players.map((p) => p.lives)

describe('dollarBill engine', () => {
  it('deals 8 digits from 0 to 9 to everyone, every round', () => {
    let s = E.init(['a', 'b', 'c'], { lives: 3 }, rng)
    const seen = new Set<number>()
    for (let i = 0; i < 60; i++) {
      for (const p of s.players) {
        expect(p.digits).toHaveLength(BILL_LENGTH)
        p.digits.forEach((d) => seen.add(d))
      }
      s = E.nextRound({ ...s, phase: 'reveal', nextStarter: 'a' }, rng)
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('orders bids by quantity, then digit, with 0 lowest', () => {
    const s = ok(bid(make(['00000000', '11111111']), 'p0', 2, 5))
    expect(bid(s, 'p1', 2, 5).ok).toBe(false)
    expect(bid(s, 'p1', 2, 0).ok).toBe(false)
    expect(bid(s, 'p1', 1, 9).ok).toBe(false)
    expect(bid(s, 'p1', 2, 6).ok).toBe(true)
    expect(bid(s, 'p1', 3, 0).ok).toBe(true)
  })

  it('rejects impossible bids, acting out of turn, and calling nothing', () => {
    const s = make(['00000000', '11111111'])
    for (const [q, d] of [[17, 1], [0, 1], [1, 10], [1, -1], [1.5, 1]] as const) expect(bid(s, 'p0', q, d).ok).toBe(false)
    expect(bid(s, 'p1', 1, 1).ok).toBe(false)
    expect(E.apply(s, 'p0', { type: 'call' }, rng).ok).toBe(false)
  })

  it('a true bid costs the caller a life; a false one costs the bidder', () => {
    const s = make(['77123456', '71234560', '00000000'])
    const truth = ok(E.apply(ok(bid(s, 'p0', 3, 7)), 'p1', { type: 'call' }, rng))
    expect(truth.lastResult).toMatchObject({ actualCount: 3, loserId: 'p1', eliminatedId: null })
    expect(lives(truth)).toEqual([3, 2, 3])
    const lie = ok(E.apply(ok(bid(s, 'p0', 4, 7)), 'p1', { type: 'call' }, rng))
    expect(lives(lie)).toEqual([2, 3, 3])
    const next = E.nextRound(lie, rng)
    expect(E.currentPlayer(next)).toBe('p0') // the loser starts, with a full new bill
    expect(next.players[0]!.digits).toHaveLength(BILL_LENGTH)
  })

  it('losing your last life puts you out; the last player standing wins', () => {
    let s = make(['11111111', '22222222', '33333333'], 1)
    s = ok(E.apply(ok(bid(s, 'p0', 1, 9)), 'p1', { type: 'call' }, rng))
    expect(s).toMatchObject({ phase: 'reveal', lastResult: { eliminatedId: 'p0' } })
    s = E.nextRound(s, rng)
    expect(s.players[0]!.digits).toEqual([])
    expect(E.currentPlayer(s)).toBe('p1')
    s = { ...s, players: s.players.map((p) => ({ ...p, digits: p.digits.map(() => 1) })) }
    s = ok(E.apply(ok(bid(s, 'p1', 1, 9)), 'p2', { type: 'call' }, rng))
    expect(s).toMatchObject({ phase: 'over', winnerId: 'p2' })
  })

  it("a leaver's digits count until the round ends, and they never come back", () => {
    let s = ok(bid(make(['77700000', '71111111', '22222222']), 'p0', 4, 7))
    s = E.forfeit(s, 'p0')
    expect(E.viewFor(s, 'p1').totalDigits).toBe(24)
    const called = ok(E.apply(s, 'p1', { type: 'call' }, rng))
    expect(called.lastResult).toMatchObject({ actualCount: 4, loserId: 'p1' })
    // Their false bid costs nobody else.
    s = E.forfeit(ok(bid(make(['77700000', '71111111', '22222222']), 'p0', 5, 7)), 'p0')
    s = E.nextRound(ok(E.apply(s, 'p1', { type: 'call' }, rng)), rng)
    expect(lives(s)).toEqual([0, 3, 3])
    expect(s.players[0]!.digits).toEqual([])
    expect(E.forfeit(s, 'p1')).toMatchObject({ phase: 'over', winnerId: 'p2' })
  })

  it("views never show other players' digits before a call", () => {
    const s = make(['01234567', '98765432'])
    const v = E.viewFor(s, 'p0')
    expect(v.players.map((p) => p.digits)).toEqual([[0, 1, 2, 3, 4, 5, 6, 7], null])
    expect(E.viewFor(s, 'spectator').players.every((p) => p.digits === null)).toBe(true)
    expect(v.lastResult).toBeNull()
  })

  it('timeout opens with the lowest bid, otherwise calls', () => {
    const s = make(['01234567', '98765432'])
    expect(E.timeoutAction(s)).toEqual({ type: 'bid', qty: 1, face: 0 })
    expect(E.timeoutAction(ok(E.apply(s, 'p0', E.timeoutAction(s), rng)))).toEqual({ type: 'call' })
  })
})

describe('dollarBill odds and bot', () => {
  it('odds use a 1 in 10 chance per digit and count your own', () => {
    const v = billAsDice(E.viewFor(make(['77012345', '00000000']), 'p0'))
    expect(diceOdds(v, 'p0', { qty: 1, face: 9 }, false)).toBeCloseTo(1 - 0.9 ** 16)
    expect(diceOdds(v, 'p0', { qty: 3, face: 7 }, true)).toBeCloseTo(1 - 0.9 ** 8)
    expect(diceOdds(v, 'p0', { qty: 2, face: 7 }, true)).toBeCloseTo(1)
  })

  it.each(BOT_LEVELS)('%s: only legal moves, games finish', (level) => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = seededRng(seed)
      let s = E.init(Array.from({ length: 2 + (seed % 7) }, (_, i) => `b${i}`), { lives: 1 + (seed % 3) }, r)
      for (let moves = 0; s.phase !== 'over'; moves++) {
        if (moves > 5000) throw new Error('did not finish')
        if (s.phase === 'reveal') { s = E.nextRound(s, r); continue }
        const me = E.currentPlayer(s)!
        s = ok(E.apply(s, me, billBotAction(E.viewFor(s, me), me, r, level), r))
      }
      expect(s.winnerId).toBeTruthy()
    }
  })

  it('never calls a bid its own bill proves', () => {
    const s = ok(bid(make(['00000000', '77712345']), 'p0', 3, 7))
    for (const level of BOT_LEVELS)
      for (let seed = 1; seed <= 20; seed++)
        expect(billBotAction(E.viewFor(s, 'p1'), 'p1', seededRng(seed), level).type).toBe('bid')
  })
})
