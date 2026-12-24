import { z } from 'zod'
import { GAME_TYPES, LOOK_COLORS, LOOK_EXTRAS, LOOK_SHAPES, type GameType } from './constants'
import type { PlayerId } from './engine'
import { BOT_LEVELS, type BotLevel } from './games/botStyle'
import type { BillView } from './games/dollarBill'
import type { DiceView } from './games/liarsDice'
import type { MiaView } from './games/mia'
import type { PokerView } from './games/liarsPoker'

const Name = z.string().trim().min(1).max(20)

export const DiceConfigSchema = z.object({
  startingDice: z.number().int().min(1).max(10),
  onesWild: z.boolean(),
  spotOn: z.boolean(),
})

export const PokerConfigSchema = z.object({
  startingCards: z.number().int().min(1).max(5),
  maxCards: z.number().int().min(1).max(10),
})

export const MiaConfigSchema = z.object({
  lives: z.number().int().min(1).max(6),
})

export const BillConfigSchema = z.object({
  lives: z.number().int().min(1).max(6),
})

export const RoomSettingsSchema = z.object({
  game: z.enum(GAME_TYPES),
  dice: DiceConfigSchema,
  poker: PokerConfigSchema,
  mia: MiaConfigSchema.default({ lives: 3 }),
  bill: BillConfigSchema.default({ lives: 3 }),
  /** 0 = no turn timer. */
  turnSeconds: z.number().int().min(0).max(300),
  /** Randomize seating order when the game starts. */
  shuffleSeats: z.boolean().default(false),
  /** Show bid odds to everyone at the table. */
  ezMode: z.boolean().default(false),
})
export type RoomSettings = z.infer<typeof RoomSettingsSchema>

/** A character someone put together in the lobby: indexes into the client's shapes and colours. */
export const LookChoiceSchema = z.object({
  shape: z.number().int().min(0).max(LOOK_SHAPES - 1),
  color: z.number().int().min(0).max(LOOK_COLORS - 1),
  extra: z.enum(LOOK_EXTRAS),
})
export type LookChoice = z.infer<typeof LookChoiceSchema>

export const DiceActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bid'), qty: z.number().int(), face: z.number().int() }),
  z.object({ type: z.literal('call') }),
  z.object({ type: z.literal('spotOn') }),
])

const RankSchema = z.number().int()
const SuitSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
/** Shape only; ranges and ordering are checked by the poker engine. */
export const ClaimSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('high'), rank: RankSchema }),
  z.object({ type: z.literal('pair'), rank: RankSchema }),
  z.object({ type: z.literal('twoPair'), high: RankSchema, low: RankSchema }),
  z.object({ type: z.literal('trips'), rank: RankSchema }),
  z.object({ type: z.literal('straight'), high: RankSchema }),
  z.object({ type: z.literal('flush'), suit: SuitSchema, high: RankSchema }),
  z.object({ type: z.literal('fullHouse'), trips: RankSchema, pair: RankSchema }),
  z.object({ type: z.literal('quads'), rank: RankSchema }),
  z.object({ type: z.literal('straightFlush'), suit: SuitSchema, high: RankSchema }),
])

export const PokerActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bid'), claim: ClaimSchema }),
  z.object({ type: z.literal('call') }),
])

export const MiaActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('roll') }),
  z.object({ type: z.literal('claim'), value: z.number().int() }),
  z.object({ type: z.literal('call') }),
  z.object({ type: z.literal('giveUp') }),
])

export const BillActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bid'), qty: z.number().int(), face: z.number().int() }),
  z.object({ type: z.literal('call') }),
])

/** `game:action` payloads are validated against the schema of the game being played. */
export const ACTION_SCHEMAS = {
  dice: DiceActionSchema,
  poker: PokerActionSchema,
  mia: MiaActionSchema,
  bill: BillActionSchema,
} satisfies Record<GameType, z.ZodTypeAny>
export type GameAction = z.infer<(typeof ACTION_SCHEMAS)[GameType]>

/** Every client → server message, sent on the `c2s` event with an ack callback. */
export const ClientMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('room:create'), name: Name }),
  z.object({ t: z.literal('room:join'), code: z.string().trim().toUpperCase().length(5), name: Name }),
  z.object({ t: z.literal('room:leave') }),
  z.object({ t: z.literal('room:settings'), settings: RoomSettingsSchema }),
  z.object({ t: z.literal('room:ready'), ready: z.boolean() }),
  z.object({ t: z.literal('room:spectate'), spectator: z.boolean() }),
  z.object({ t: z.literal('room:look'), look: LookChoiceSchema }),
  z.object({ t: z.literal('room:addBot'), level: z.enum(BOT_LEVELS).default('normal') }),
  z.object({ t: z.literal('room:removeBot'), id: z.string().max(40) }),
  z.object({ t: z.literal('room:botLevel'), id: z.string().max(40), level: z.enum(BOT_LEVELS) }),
  z.object({ t: z.literal('game:start') }),
  z.object({ t: z.literal('game:action'), action: z.custom<GameAction>((v) => typeof v === 'object' && v !== null) }),
  z.object({ t: z.literal('game:backToLobby') }),
])
export type ClientMsg = z.infer<typeof ClientMsg>

export type Ack = { ok: true } | { ok: false; error: string }

export interface RoomPlayerView {
  id: PlayerId
  name: string
  connected: boolean
  ready: boolean
  left: boolean
  /** A bot's difficulty; null for humans. */
  bot: BotLevel | null
  /** Watching, not playing: joined mid-game or the room was full. Takes a seat at the next game if there's room. */
  spectator: boolean
  /** Their chosen character; null means one is picked for them. */
  look: LookChoice | null
}

export interface ScoreView {
  id: PlayerId
  name: string
  wins: number
  games: number
}

export interface RoomView {
  code: string
  hostId: PlayerId
  status: 'lobby' | 'playing'
  players: RoomPlayerView[]
  settings: RoomSettings
  /** Wins this room, best first; everyone who has played a game here. */
  scores: ScoreView[]
  /** Epoch ms when the current turn auto-plays, or when the reveal pause ends and the next round deals. */
  deadline: number | null
  /** Server clock when this was sent. The client uses it to convert `deadline` to its own clock. */
  now: number
}

/** Server → client `state` event: everything this player is allowed to see. */
export interface StateMsg {
  you: PlayerId
  room: RoomView | null
  game: DiceView | PokerView | MiaView | BillView | null
}

/** Server → client `session` event, sent on connect. */
export interface SessionMsg {
  token: string
  playerId: PlayerId
}

export const DEFAULT_SETTINGS: RoomSettings = {
  game: 'dice',
  dice: { startingDice: 5, onesWild: false, spotOn: true },
  poker: { startingCards: 1, maxCards: 5 },
  mia: { lives: 3 },
  bill: { lives: 3 },
  turnSeconds: 45,
  shuffleSeats: false,
  ezMode: false,
}
