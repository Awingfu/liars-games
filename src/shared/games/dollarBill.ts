import type { GameEngine, PlayerId, Result, Rng } from '../engine'
import { aliveIndexFrom, nextAliveIndex } from '../turns'
import { countFace, isLegalRaise, type Bid, type PlacedBid } from './liarsDice'

/**
 * Dollar-bill Liar's Poker. Everyone holds a bill with 8 random digits and bids
 * how many of a digit there are across all bills ("four 7s"). Bidding works like
 * Liar's Dice without wilds, with 0 the lowest digit and 9 the highest. Whoever
 * is wrong on a call loses a life; everyone gets a new bill each round.
 */

export interface BillConfig {
  lives: number
}

/** `face` is the digit being bid on, 0–9. */
export type BillAction = ({ type: 'bid' } & Bid) | { type: 'call' }

export interface BillResult {
  callerId: PlayerId
  bid: PlacedBid
  actualCount: number
  /** Everyone's bill when the call was made. */
  hands: Record<PlayerId, number[]>
  loserId: PlayerId
  eliminatedId: PlayerId | null
}

interface BillPlayer {
  id: PlayerId
  /** 0 = out. Someone who leaves mid-round is out, but their digits count until the round ends. */
  lives: number
  digits: number[]
}

export interface BillState {
  config: BillConfig
  players: BillPlayer[]
  round: number
  phase: 'bidding' | 'reveal' | 'over'
  turn: number
  bid: PlacedBid | null
  history: PlacedBid[]
  lastResult: BillResult | null
  nextStarter: PlayerId | null
  winnerId: PlayerId | null
}

export interface BillView {
  game: 'bill'
  phase: BillState['phase']
  round: number
  config: BillConfig
  players: { id: PlayerId; lives: number; digitCount: number; digits: number[] | null }[]
  totalDigits: number
  turnPlayerId: PlayerId | null
  bid: PlacedBid | null
  history: PlacedBid[]
  lastResult: BillResult | null
  winnerId: PlayerId | null
}

export const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export const BILL_LENGTH = 8

const newBill = (rng: Rng) => Array.from({ length: BILL_LENGTH }, () => rng.int(DIGITS.length))
const alive = (p: BillPlayer) => p.lives > 0
const totalDigits = (s: BillState) => s.players.reduce((n, p) => n + p.digits.length, 0)

const err = (error: string): Result<BillState> => ({ ok: false, error })

function resolveCall(s: BillState, callerId: PlayerId): BillState {
  const bid = s.bid!
  const actualCount = countFace(s.players.map((p) => p.digits), bid.face, false)
  const loserId = actualCount >= bid.qty ? callerId : bid.by
  const players = s.players.map((p) => (p.id === loserId ? { ...p, lives: Math.max(0, p.lives - 1) } : p))
  const loserIdx = players.findIndex((p) => p.id === loserId)
  const lastResult: BillResult = {
    callerId,
    bid,
    actualCount,
    hands: Object.fromEntries(s.players.map((p) => [p.id, p.digits])),
    loserId,
    eliminatedId: alive(players[loserIdx]!) ? null : loserId,
  }
  const remaining = players.filter(alive)
  if (remaining.length <= 1)
    return { ...s, players, phase: 'over', lastResult, nextStarter: null, winnerId: remaining[0]?.id ?? null }
  return { ...s, players, phase: 'reveal', lastResult, nextStarter: players[aliveIndexFrom(players, loserIdx, alive)]!.id }
}

export const dollarBill: GameEngine<BillState, BillAction, BillConfig, BillView> = {
  defaultConfig: { lives: 3 },

  canStart(_playerCount, { lives }) {
    return Number.isInteger(lives) && lives >= 1 && lives <= 6 ? null : 'Lives must be between 1 and 6'
  },

  init(playerIds, config, rng) {
    return {
      config,
      players: playerIds.map((id) => ({ id, lives: config.lives, digits: newBill(rng) })),
      round: 1,
      phase: 'bidding',
      turn: rng.int(playerIds.length),
      bid: null,
      history: [],
      lastResult: null,
      nextStarter: null,
      winnerId: null,
    }
  },

  apply(s, playerId, action) {
    if (s.phase !== 'bidding') return err('Not accepting moves right now')
    if (s.players[s.turn]?.id !== playerId) return err("It's not your turn")

    switch (action.type) {
      case 'bid': {
        const { qty, face } = action
        if (!Number.isInteger(qty) || !Number.isInteger(face) || face < 0 || face > 9 || qty < 1) return err('Invalid bid')
        if (qty > totalDigits(s)) return err(`There are only ${totalDigits(s)} digits in play`)
        if (!isLegalRaise(s.bid, action, false)) return err('Bid must be higher than the current bid')
        const bid = { qty, face, by: playerId }
        return { ok: true, value: { ...s, bid, history: [...s.history, bid], turn: nextAliveIndex(s.players, s.turn, alive) } }
      }
      case 'call':
        if (!s.bid) return err('Nothing to call yet')
        return { ok: true, value: resolveCall(s, playerId) }
    }
  },

  nextRound(s, rng) {
    if (s.phase !== 'reveal') return s
    const players = s.players.map((p) => ({ ...p, digits: alive(p) ? newBill(rng) : [] }))
    return {
      ...s,
      players,
      round: s.round + 1,
      phase: 'bidding',
      turn: aliveIndexFrom(players, players.findIndex((p) => p.id === s.nextStarter), alive),
      bid: null,
      history: [],
      lastResult: null,
      nextStarter: null,
    }
  },

  forfeit(s, playerId) {
    const idx = s.players.findIndex((p) => p.id === playerId)
    if (idx < 0 || s.phase === 'over') return s
    const players = s.players.map((p) => (p.id === playerId ? { ...p, lives: 0 } : p))
    const remaining = players.filter(alive)
    if (remaining.length <= 1)
      return { ...s, players, phase: 'over', nextStarter: null, winnerId: remaining[0]?.id ?? null }
    let { turn, nextStarter } = s
    if (s.phase === 'bidding' && turn === idx) turn = nextAliveIndex(players, idx, alive)
    if (nextStarter === playerId) nextStarter = players[nextAliveIndex(players, idx, alive)]!.id
    return { ...s, players, turn, nextStarter }
  },

  timeoutAction(s) {
    return s.bid ? { type: 'call' } : { type: 'bid', qty: 1, face: 0 }
  },

  currentPlayer(s) {
    return s.phase === 'bidding' ? s.players[s.turn]!.id : null
  },

  phase(s) {
    return s.phase === 'bidding' ? 'playing' : s.phase
  },

  viewFor(s, viewer) {
    return {
      game: 'bill',
      phase: s.phase,
      round: s.round,
      config: s.config,
      players: s.players.map((p) => ({
        id: p.id,
        lives: p.lives,
        digitCount: p.digits.length,
        digits: p.id === viewer ? p.digits : null,
      })),
      totalDigits: totalDigits(s),
      turnPlayerId: s.phase === 'bidding' ? s.players[s.turn]!.id : null,
      bid: s.bid,
      history: s.history,
      lastResult: s.lastResult,
      winnerId: s.winnerId,
    }
  },
}
