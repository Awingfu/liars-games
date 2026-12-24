import type { StateMsg } from './protocol'

/**
 * Move the server's deadline onto this device's clock, so a wrong device clock
 * doesn't skew countdowns. Off only by the message's travel time.
 */
export function toLocalClock(msg: StateMsg, localNow: number): StateMsg {
  const { room } = msg
  if (!room?.deadline) return msg
  return { ...msg, room: { ...room, now: localNow, deadline: localNow + (room.deadline - room.now) } }
}
