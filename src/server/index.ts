import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import path from 'node:path'
import compression from 'compression'
import express from 'express'
import { Server } from 'socket.io'
import { ClientMsg, type Ack, type SessionMsg, type StateMsg } from '../shared/protocol'
import { RoomError, RoomManager } from './rooms'

const PORT = Number(process.env.PORT ?? 3001)

const app = express()
app.get('/healthz', (_req, res) => res.send('ok'))
if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(import.meta.dirname, '../../dist')
  app.use(compression())
  // Vite puts a content hash in these filenames, so they never change.
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }))
  app.use('/assets', (_req, res) => res.sendStatus(404))
  app.use(express.static(dist))
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}
const http = createServer(app)
const io = new Server(http, {
  maxHttpBufferSize: 10_000,
  // Notice a dropped connection within 15s (default 45s), so its seat can be reclaimed by name sooner.
  pingInterval: 10_000,
  pingTimeout: 5_000,
})

const playerRoom = (playerId: string) => `p:${playerId}`
const rooms = new RoomManager((playerId, msg: StateMsg) => io.to(playerRoom(playerId)).emit('state', msg))

/** Session token (secret, kept in sessionStorage) → public player id. */
const sessions = new Map<string, string>()
/** Open socket count per player, so multiple tabs don't flap "connected". */
const socketCount = new Map<string, number>()

setInterval(() => {
  rooms.sweep()
  // Forget sessions with no open tab and no seat to come back to; a returning tab just gets a new one.
  for (const [token, id] of sessions) if (!socketCount.has(id) && !rooms.roomCodeOf(id)) sessions.delete(token)
}, 60_000).unref()

io.use((socket, next) => {
  const token = socket.handshake.auth?.token
  let playerId = typeof token === 'string' ? sessions.get(token) : undefined
  let sessionToken = token as string
  if (!playerId) {
    sessionToken = randomUUID()
    playerId = randomUUID().slice(0, 8)
    sessions.set(sessionToken, playerId)
  }
  socket.data.playerId = playerId
  socket.data.token = sessionToken
  next()
})

/**
 * Point a session at a different player (seat reclaim). Every socket on that
 * token follows, and tokens of the abandoned session for `to` stop working.
 */
function switchPlayer(token: string, from: string, to: string) {
  for (const [t, id] of sessions) if (id === to && t !== token) sessions.delete(t)
  sessions.set(token, to)
  io.in(playerRoom(from)).socketsJoin(playerRoom(to))
  io.in(playerRoom(from)).socketsLeave(playerRoom(from))
  socketCount.set(to, (socketCount.get(to) ?? 0) + (socketCount.get(from) ?? 0))
  socketCount.delete(from)
}

io.on('connection', (socket) => {
  const token: string = socket.data.token
  // Resolve per message: a seat reclaim can change which player this session is.
  const me = () => sessions.get(token) ?? socket.data.playerId
  const playerId = me()
  socket.join(playerRoom(playerId))
  socket.emit('session', { token, playerId } satisfies SessionMsg)

  socketCount.set(playerId, (socketCount.get(playerId) ?? 0) + 1)
  rooms.setConnected(playerId, true)
  socket.emit('state', rooms.stateFor(playerId))

  // Simple token bucket: 10 messages/sec burst, refills 5/sec.
  let tokens = 10
  let last = Date.now()

  socket.on('c2s', (raw: unknown, ack?: (a: Ack) => void) => {
    const reply = typeof ack === 'function' ? ack : () => {}
    const now = Date.now()
    tokens = Math.min(10, tokens + ((now - last) / 1000) * 5)
    last = now
    if (tokens < 1) return reply({ ok: false, error: 'Slow down' })
    tokens--

    const parsed = ClientMsg.safeParse(raw)
    if (!parsed.success) return reply({ ok: false, error: 'Bad message' })
    const msg = parsed.data
    const playerId = me()
    try {
      switch (msg.t) {
        case 'room:create': rooms.create(playerId, msg.name); break
        case 'room:join': {
          const seat = rooms.join(playerId, msg.code, msg.name)
          if (seat !== playerId) {
            switchPlayer(token, playerId, seat)
            io.to(playerRoom(seat)).emit('session', { token, playerId: seat } satisfies SessionMsg)
            io.to(playerRoom(seat)).emit('state', rooms.stateFor(seat))
          }
          break
        }
        case 'room:leave': rooms.leave(playerId); break
        case 'room:settings': rooms.updateSettings(playerId, msg.settings); break
        case 'room:ready': rooms.setReady(playerId, msg.ready); break
        case 'room:spectate': rooms.setSpectator(playerId, msg.spectator); break
        case 'room:look': rooms.setLook(playerId, msg.look); break
        case 'room:addBot': rooms.addBot(playerId, msg.level); break
        case 'room:botLevel': rooms.setBotLevel(playerId, msg.id, msg.level); break
        case 'room:removeBot': rooms.removeBot(playerId, msg.id); break
        case 'game:start': rooms.start(playerId); break
        case 'game:action': rooms.act(playerId, msg.action); break
        case 'game:backToLobby': rooms.backToLobby(playerId); break
      }
      reply({ ok: true })
    } catch (e) {
      if (e instanceof RoomError) return reply({ ok: false, error: e.message })
      console.error(e)
      reply({ ok: false, error: 'Server error' })
    }
  })

  socket.on('disconnect', () => {
    const playerId = me()
    const n = (socketCount.get(playerId) ?? 1) - 1
    if (n > 0) return void socketCount.set(playerId, n)
    socketCount.delete(playerId)
    rooms.setConnected(playerId, false)
  })
})

http.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`))
