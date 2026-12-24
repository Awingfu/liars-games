import type { Rng } from '../engine'
import type { BotLevel } from './botStyle'
import { DIGITS, type BillAction, type BillView } from './dollarBill'
import { diceBotAction, type CountView } from './liarsDiceBot'

/** A bill is a hand of ten-sided dice, so the dice odds and bot work on it as they are. */
export const billAsDice = (v: BillView): CountView => ({
  faces: DIGITS,
  config: { startingDice: 0, onesWild: false, spotOn: false },
  players: v.players.map((p) => ({ id: p.id, diceCount: p.digitCount, dice: p.digits })),
  totalDice: v.totalDigits,
  bid: v.bid,
  history: v.history,
})

export function billBotAction(view: BillView, me: string, rng: Rng, level: BotLevel = 'normal'): BillAction {
  const action = diceBotAction(billAsDice(view), me, rng, level)
  return action.type === 'bid' ? action : { type: 'call' }
}
