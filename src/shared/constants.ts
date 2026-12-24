/** Values the browser needs too. Kept apart from protocol.ts so the client bundle doesn't include zod. */

export const MAX_PLAYERS = 8

export const GAME_TYPES = ['dice', 'poker', 'mia', 'bill'] as const
export type GameType = (typeof GAME_TYPES)[number]
export const GAME_NAMES: Record<GameType, string> = {
  dice: "Liar's Dice",
  poker: "Liar's Poker",
  mia: 'Mia',
  bill: 'Dollar Bill',
}
