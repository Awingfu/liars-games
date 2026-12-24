import { randomInt } from 'node:crypto'
import { GAME_NAMES, MAX_PLAYERS, type GameType } from '../shared/constants'
import type { GameEngine, PlayerId, Rng } from '../shared/engine'
import type { BotLevel } from '../shared/games/botStyle'
import { dollarBill } from '../shared/games/dollarBill'
import { billBotAction } from '../shared/games/dollarBillBot'
import { liarsDice } from '../shared/games/liarsDice'
import { diceBotAction } from '../shared/games/liarsDiceBot'
import { liarsPoker } from '../shared/games/liarsPoker'
import { pokerBotAction } from '../shared/games/liarsPokerBot'
import { mia } from '../shared/games/mia'
import { miaBotAction } from '../shared/games/miaBot'
import {
  ACTION_SCHEMAS,
  DEFAULT_SETTINGS,
  type LookChoice,
  type RoomSettings,
  type RoomView,
  type ScoreView,
  type StateMsg,
} from '../shared/protocol'

/** Rooms hold opaque engine state; each engine only ever sees its own. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEngine = GameEngine<any, any, any, NonNullable<StateMsg['game']>>
const ENGINES: Record<GameType, AnyEngine> = { dice: liarsDice, poker: liarsPoker, mia, bill: dollarBill }
/** Bot players for each game, given the bot's own redacted view. Games without one can't have bots. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BOTS: Partial<Record<GameType, (view: any, me: PlayerId, rng: Rng, level: BotLevel) => unknown>> = {
  dice: diceBotAction,
  poker: pokerBotAction,
  mia: miaBotAction,
  bill: billBotAction,
}

/** How long a bot "thinks" before moving, so humans can follow along. */
const BOT_DELAY_MS = [1200, 2400] as const

const REVEAL_MS = 5000
/** Turn limit used for a disconnected player when the room has no timer. */
const DISCONNECTED_TURN_MS = 60_000
/** How long a host can be disconnected (e.g. refreshing) before someone else takes over. */
const HOST_GRACE_MS = 15_000
const ABANDONED_ROOM_MS = 10 * 60_000
/** Same, for a game where only bots are left at the table. */
const BOTS_ONLY_GAME_MS = 2 * 60_000
/** Players plus spectators. */
const MAX_MEMBERS = 20

export const cryptoRng: Rng = { int: (max) => randomInt(max) }

interface RoomPlayer {
  id: PlayerId
  name: string
  connected: boolean
  ready: boolean
  left: boolean
  /** A bot's difficulty; null for humans. */
  bot: BotLevel | null
  /** Watching instead of playing. */
  spectator: boolean
  look: LookChoice | null
}

interface Room {
  code: string
  hostId: PlayerId
  status: 'lobby' | 'playing'
  players: RoomPlayer[]
  settings: RoomSettings
  /** Game type of `state`, fixed when the game starts. */
  playing: GameType | null
  state: unknown
  deadline: number | null
  timer: NodeJS.Timeout | null
  emptySince: number | null
  /** Pending host handover while the host is disconnected. */
  hostTimer: NodeJS.Timeout | null
  /** Who is seated in the current game, in seat order. */
  seats: PlayerId[]
  /** Whether the current game's result has been added to `scores`. */
  scored: boolean
  scores: Map<PlayerId, ScoreView>
}

export class RoomError extends Error {}
function fail(msg: string): never {
  throw new RoomError(msg)
}

/** Names match ignoring case and extra whitespace ("Sam" = " sam " = "SAM"). */
const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no I/L/O/0/1

export class RoomManager {
  private rooms = new Map<string, Room>()
  private roomOf = new Map<PlayerId, string>()

  constructor(
    /** Called with each player's personalized state whenever a room changes. */
    private send: (playerId: PlayerId, msg: StateMsg) => void,
    private rng: Rng = cryptoRng,
  ) {}

  // ---- queries ----

  roomCodeOf(playerId: PlayerId) {
    return this.roomOf.get(playerId)
  }

  stateFor(playerId: PlayerId): StateMsg {
    const room = this.findRoom(playerId)
    if (!room) return { you: playerId, room: null, game: null }
    const view: RoomView = {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      players: room.players.map(({ id, name, connected, ready, left, bot, spectator, look }) => ({ id, name, connected, ready, left, bot, spectator, look })),
      settings: room.settings,
      scores: [...room.scores.values()].sort((a, b) => b.wins - a.wins || a.games - b.games || a.name.localeCompare(b.name)),
      deadline: room.deadline,
      now: Date.now(),
    }
    return { you: playerId, room: view, game: room.state ? this.engine(room).viewFor(room.state, playerId) : null }
  }

  // ---- lobby ----

  create(playerId: PlayerId, name: string) {
    this.leave(playerId)
    let code: string
    do code = Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
    while (this.rooms.has(code))
    const room: Room = {
      code,
      hostId: playerId,
      status: 'lobby',
      players: [{ id: playerId, name, connected: true, ready: false, left: false, bot: null, spectator: false, look: null }],
      settings: structuredClone(DEFAULT_SETTINGS),
      playing: null,
      state: null,
      deadline: null,
      timer: null,
      emptySince: null,
      hostTimer: null,
      seats: [],
      scored: false,
      scores: new Map(),
    }
    this.rooms.set(code, room)
    this.roomOf.set(playerId, code)
    this.broadcast(room)
  }

  /**
   * Join a room. Returns the player id the caller now plays as: normally their
   * own, but joining with the name of a disconnected seat reclaims that seat
   * (e.g. after a phone browser dropped the tab), so the caller must switch ids.
   * Joining mid-game, or a full lobby, makes you a spectator.
   */
  join(playerId: PlayerId, code: string, name: string): PlayerId {
    const room = this.rooms.get(code) ?? fail('Room not found')
    const existing = room.players.find((p) => p.id === playerId && !p.left)
    const awaySeat = !existing && room.players.find((p) => !p.bot && !p.left && !p.connected && sameName(p.name, name))
    if (awaySeat) {
      this.leave(playerId)
      this.setConnected(awaySeat.id, true)
      return awaySeat.id
    }
    const nameTaken = room.players.some((p) => !p.left && p.id !== playerId && sameName(p.name, name))
    if (existing) {
      existing.connected = true
      if (room.status === 'lobby' && !nameTaken) existing.name = name
    } else {
      if (room.players.filter((p) => !p.left).length >= MAX_MEMBERS) fail('Room is full')
      if (nameTaken) fail(`Someone in this room is already called "${name}". Pick another name.`)
      this.leave(playerId)
      const spectator = room.status !== 'lobby' || this.seated(room).length >= MAX_PLAYERS
      room.players.push({ id: playerId, name, connected: true, ready: false, left: false, bot: null, spectator, look: null })
      this.roomOf.set(playerId, code)
    }
    this.updatePresence(room)
    this.broadcast(room)
    return playerId
  }

  leave(playerId: PlayerId) {
    const room = this.findRoom(playerId)
    if (!room) return
    this.roomOf.delete(playerId)
    const leaver = room.players.find((p) => p.id === playerId)!
    if (room.status === 'lobby' || leaver.spectator) {
      room.players = room.players.filter((p) => p.id !== playerId)
    } else {
      leaver.left = true
      leaver.connected = false
      const engine = this.engine(room)
      const before = room.state
      room.state = engine.forfeit(before, playerId)
      // Leave the clock alone unless this ended the game or passed the turn on.
      if (engine.phase(room.state) !== engine.phase(before) || engine.currentPlayer(room.state) !== engine.currentPlayer(before))
        this.schedule(room)
    }
    if (room.hostId === playerId) this.passHost(room)
    this.send(playerId, { you: playerId, room: null, game: null })
    if (!room.players.some((p) => !p.left && !p.bot)) return this.destroy(room)
    this.updatePresence(room)
    this.broadcast(room)
  }

  updateSettings(playerId: PlayerId, settings: RoomSettings) {
    const room = this.hostRoom(playerId)
    if (room.status !== 'lobby') fail('Settings are locked during a game')
    room.settings = settings
    for (const p of room.players) p.ready = !!p.bot
    this.broadcast(room)
  }

  /** Cosmetic, so it's allowed at any time and doesn't affect who's ready. */
  setLook(playerId: PlayerId, look: LookChoice) {
    const room = this.findRoom(playerId) ?? fail('Not in a room')
    room.players.find((p) => p.id === playerId)!.look = look
    this.broadcast(room)
  }

  addBot(playerId: PlayerId, level: BotLevel = 'normal') {
    const room = this.hostRoom(playerId)
    if (room.status !== 'lobby') fail('Game already started')
    if (this.seated(room).length >= MAX_PLAYERS) fail('Room is full')
    let n = 1
    while (room.players.some((p) => sameName(p.name, `Bot ${n}`))) n++
    let id: PlayerId
    do id = `bot-${randomInt(1e9).toString(36)}`
    while (room.players.some((p) => p.id === id))
    room.players.push({ id, name: `Bot ${n}`, connected: true, ready: true, left: false, bot: level, spectator: false, look: null })
    this.broadcast(room)
  }

  setBotLevel(playerId: PlayerId, botId: PlayerId, level: BotLevel) {
    const room = this.hostRoom(playerId)
    if (room.status !== 'lobby') fail('Game already started')
    const bot = room.players.find((p) => p.id === botId && p.bot) ?? fail('No such bot')
    bot.bot = level
    this.broadcast(room)
  }

  removeBot(playerId: PlayerId, botId: PlayerId) {
    const room = this.hostRoom(playerId)
    if (room.status !== 'lobby') fail('Game already started')
    if (!room.players.some((p) => p.id === botId && p.bot)) fail('No such bot')
    room.players = room.players.filter((p) => p.id !== botId)
    this.broadcast(room)
  }

  /** In the lobby, sit out the next game to watch, or take a free seat. */
  setSpectator(playerId: PlayerId, spectator: boolean) {
    const room = this.findRoom(playerId) ?? fail('Not in a room')
    if (room.status !== 'lobby') fail('Game already started')
    const p = room.players.find((p) => p.id === playerId)!
    if (!spectator && p.spectator && this.seated(room).length >= MAX_PLAYERS) fail('No free seats')
    p.spectator = spectator
    p.ready = false
    this.broadcast(room)
  }

  setReady(playerId: PlayerId, ready: boolean) {
    const room = this.findRoom(playerId) ?? fail('Not in a room')
    if (room.status !== 'lobby') fail('Game already started')
    room.players.find((p) => p.id === playerId)!.ready = ready
    this.broadcast(room)
  }

  start(playerId: PlayerId) {
    const room = this.hostRoom(playerId)
    if (room.status !== 'lobby') fail('Game already started')
    // Someone who dropped before readying up doesn't hold up the game: they watch this one.
    const absent = this.seated(room).filter((p) => p.id !== room.hostId && !p.connected && !p.ready)
    const seated = this.seated(room).filter((p) => !absent.includes(p))
    if (seated.length < 2) fail('Need at least 2 players')
    if (seated.some((p) => p.id !== room.hostId && !p.ready)) fail('Everyone must be ready')
    const game = room.settings.game
    const engine = ENGINES[game]
    const config = room.settings[game]
    if (seated.some((p) => p.bot) && !BOTS[game]) fail(`Bots can't play ${GAME_NAMES[game]} yet`)
    const problem = engine.canStart?.(seated.length, config)
    if (problem) fail(problem)
    for (const p of absent) p.spectator = true
    room.status = 'playing'
    room.playing = game
    const seats = seated.map((p) => p.id)
    if (room.settings.shuffleSeats)
      for (let i = seats.length - 1; i > 0; i--) {
        const j = this.rng.int(i + 1)
        ;[seats[i], seats[j]] = [seats[j]!, seats[i]!]
      }
    room.state = engine.init(seats, config, this.rng)
    room.seats = seats
    room.scored = false
    this.schedule(room)
    this.broadcast(room)
  }

  backToLobby(playerId: PlayerId) {
    const room = this.hostRoom(playerId)
    if (room.status !== 'playing' || !room.state || this.engine(room).phase(room.state) !== 'over') fail('Game is not over')
    this.clearTimer(room)
    room.status = 'lobby'
    room.playing = null
    room.state = null
    room.players = room.players.filter((p) => !p.left)
    // Spectators take any free seats, in the order they arrived.
    let free = MAX_PLAYERS - this.seated(room).length
    for (const p of room.players) if (p.spectator && free > 0) { p.spectator = false; free-- }
    for (const p of room.players) p.ready = !!p.bot
    room.seats = []
    this.broadcast(room)
  }

  // ---- gameplay ----

  act(playerId: PlayerId, rawAction: unknown) {
    const room = this.findRoom(playerId) ?? fail('Not in a room')
    if (!room.state || !room.playing) fail('No game running')
    const action = ACTION_SCHEMAS[room.playing].safeParse(rawAction)
    if (!action.success) fail('Invalid move')
    const result = this.engine(room).apply(room.state, playerId, action.data, this.rng)
    if (!result.ok) fail(result.error)
    room.state = result.value
    this.schedule(room)
    this.broadcast(room)
  }

  // ---- connections ----

  setConnected(playerId: PlayerId, connected: boolean) {
    const room = this.findRoom(playerId)
    if (!room) return
    const p = room.players.find((p) => p.id === playerId)
    if (!p || p.left) return
    p.connected = connected
    this.updatePresence(room)
    // Without a room timer, a disconnected player's turn still needs a limit.
    if (room.state && room.settings.turnSeconds === 0 && this.engine(room).currentPlayer(room.state) === playerId)
      this.schedule(room)
    this.broadcast(room)
  }

  /** Remove rooms nobody has been connected to for a while. */
  sweep(now = Date.now()) {
    for (const room of this.rooms.values()) {
      const botsOnly = room.status === 'playing' && room.players.some((p) => p.bot)
      if (room.emptySince && now - room.emptySince > (botsOnly ? BOTS_ONLY_GAME_MS : ABANDONED_ROOM_MS)) this.destroy(room)
    }
  }

  // ---- internals ----

  /** After anyone connects, disconnects or leaves: track abandonment and a missing host. */
  private updatePresence(room: Room) {
    const empty = room.players.every((p) => p.bot || !p.connected)
    if (empty !== (room.emptySince !== null)) {
      room.emptySince = empty ? Date.now() : null
      // Pauses the game when the last human (player or spectator) drops, and resumes it when one is back.
      this.schedule(room)
    }

    if (room.players.find((p) => p.id === room.hostId)?.connected) {
      if (room.hostTimer) clearTimeout(room.hostTimer)
      room.hostTimer = null
    } else {
      room.hostTimer ??= setTimeout(() => {
        room.hostTimer = null
        // With nobody here to take over, the next person to connect restarts the wait.
        if (!room.players.some((p) => !p.bot && p.connected)) return
        this.passHost(room)
        this.broadcast(room)
      }, HOST_GRACE_MS)
    }
  }

  /** Give the room to another human, preferring connected ones, then players over spectators. */
  private passHost(room: Room) {
    const humans = room.players.filter((p) => !p.left && !p.bot && p.id !== room.hostId)
    const present = humans.filter((p) => p.connected)
    const pool = present.length ? present : humans
    const next = pool.find((p) => !p.spectator) ?? pool[0]
    if (next) room.hostId = next.id
  }

  /** Arm the right timer for the room's current phase. */
  private schedule(room: Room) {
    this.clearTimer(room)
    const s = room.state
    if (!s) return
    const engine = this.engine(room)
    const phase = engine.phase(s)
    if (phase === 'over') this.recordResult(room)
    if (room.emptySince !== null) return // paused: nobody is here to play or watch
    if (phase === 'reveal') {
      room.deadline = Date.now() + REVEAL_MS
      room.timer = setTimeout(() => {
        room.state = engine.nextRound(room.state!, this.rng)
        this.schedule(room)
        this.broadcast(room)
      }, REVEAL_MS)
    } else if (phase === 'playing') {
      const current = engine.currentPlayer(s)!
      const player = room.players.find((p) => p.id === current)
      if (player?.bot && !player.left) return this.scheduleBot(room, current, player.bot)
      const connected = player?.connected
      const ms = room.settings.turnSeconds > 0 ? room.settings.turnSeconds * 1000 : connected ? 0 : DISCONNECTED_TURN_MS
      if (!ms) return
      room.deadline = Date.now() + ms
      room.timer = setTimeout(() => {
        const r = engine.apply(room.state!, current, engine.timeoutAction(room.state!), this.rng)
        if (r.ok) room.state = r.value
        this.schedule(room)
        this.broadcast(room)
      }, ms)
    }
  }

  private scheduleBot(room: Room, botId: PlayerId, level: BotLevel) {
    const [lo, hi] = BOT_DELAY_MS
    room.timer = setTimeout(() => {
      const engine = this.engine(room)
      const choose = BOTS[room.playing!]
      const view = engine.viewFor(room.state, botId)
      let r = choose ? engine.apply(room.state, botId, choose(view, botId, this.rng, level), this.rng) : null
      if (!r?.ok) r = engine.apply(room.state, botId, engine.timeoutAction(room.state), this.rng)
      if (r.ok) room.state = r.value
      this.schedule(room)
      this.broadcast(room)
    }, lo + this.rng.int(hi - lo))
  }

  /** Add a finished game to the room's scoreboard, once. */
  private recordResult(room: Room) {
    if (room.scored) return
    room.scored = true
    const view = this.engine(room).viewFor(room.state, '') as { winnerId: PlayerId | null }
    for (const id of room.seats) {
      const name = room.players.find((p) => p.id === id)?.name ?? room.scores.get(id)?.name ?? '?'
      const score = room.scores.get(id) ?? { id, name, wins: 0, games: 0 }
      score.name = name
      score.games++
      if (id === view.winnerId) score.wins++
      room.scores.set(id, score)
    }
  }

  private seated(room: Room) {
    return room.players.filter((p) => !p.spectator && !p.left)
  }

  private clearTimer(room: Room) {
    if (room.timer) clearTimeout(room.timer)
    room.timer = null
    room.deadline = null
  }

  private destroy(room: Room) {
    this.clearTimer(room)
    if (room.hostTimer) clearTimeout(room.hostTimer)
    this.rooms.delete(room.code)
    for (const p of room.players) if (this.roomOf.get(p.id) === room.code) this.roomOf.delete(p.id)
  }

  private engine(room: Room): AnyEngine {
    return ENGINES[room.playing ?? room.settings.game]
  }

  private findRoom(playerId: PlayerId) {
    const code = this.roomOf.get(playerId)
    return code ? this.rooms.get(code) : undefined
  }

  private hostRoom(playerId: PlayerId) {
    const room = this.findRoom(playerId) ?? fail('Not in a room')
    if (room.hostId !== playerId) fail('Only the host can do that')
    return room
  }

  private broadcast(room: Room) {
    for (const p of room.players) if (!p.left && !p.bot) this.send(p.id, this.stateFor(p.id))
  }
}
