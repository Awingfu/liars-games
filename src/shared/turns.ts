/** Seat of the next player after `from` who is still in, wrapping around. */
export function nextAliveIndex<P>(players: P[], from: number, alive: (p: P) => boolean): number {
  for (let i = 1; i <= players.length; i++) {
    const idx = (from + i) % players.length
    if (alive(players[idx]!)) return idx
  }
  return from
}

/** `idx` itself if that player is still in, otherwise the next one who is. */
export function aliveIndexFrom<P>(players: P[], idx: number, alive: (p: P) => boolean): number {
  return idx >= 0 && alive(players[idx]!) ? idx : nextAliveIndex(players, Math.max(idx, 0), alive)
}
