import { LOOK_COLORS, LOOK_EXTRAS, LOOK_SHAPES } from '../shared/constants'
import type { LookChoice } from '../shared/protocol'

export type Extra = LookChoice['extra']

/** A character's body outline (in a 110×150 box), its two colours, and what they're wearing. */
export interface Look {
  body: string
  color: string
  shade: string
  extra?: Extra
}

const ROBOT = 'M6 150V34Q6 16 24 16H50V2H60V16H86Q104 16 104 34V150Z'

export const HUMAN_LOOKS: Look[] = [
  { body: 'M6 150V52Q6 18 40 16Q48 0 64 4Q58 10 62 16Q104 18 104 52V150Z', color: '#ff7a4d', shade: '#c4441c' },
  { body: 'M4 150Q12 70 14 14L38 24Q55 18 72 24L96 14Q98 70 106 150Z', color: '#ff8fa3', shade: '#d9486a' },
  { body: 'M8 150V58Q8 8 55 8Q102 8 102 58V150Z', color: '#ffb52e', shade: '#d97f00' },
  { body: 'M6 150Q2 80 14 40L4 6Q28 8 36 20Q55 14 74 20Q82 8 106 6L96 40Q108 80 104 150Z', color: '#5cc8e8', shade: '#2387a8' },
  { body: 'M2 150Q2 92 16 60Q20 14 55 14Q90 14 94 60Q108 92 108 150Z', color: '#b98cf0', shade: '#7d4fc0' },
  { body: 'M8 150V44Q8 26 24 26L18 2Q34-6 42 22H68Q76-6 92 2L86 26Q102 26 102 44V150Z', color: '#5fd3a0', shade: '#26926a' },
  { body: 'M6 150V60Q6 34 22 30Q18 10 36 14Q44-2 58 8Q76-2 80 16Q96 14 90 32Q104 38 104 60V150Z', color: '#f3e08a', shade: '#b59a2c' },
  { body: 'M4 150Q8 100 20 70Q34 20 55-4Q76 20 90 70Q102 100 106 150Z', color: '#ef6f6c', shade: '#a93337' },
]

/** Bots all share the boxy robot body, so you can tell them from people at a glance. */
export const BOT_LOOKS: Look[] = [
  ['#b9d84c', '#7f9c1c'], ['#e6e2d6', '#9b9482'], ['#8fb4d9', '#4d7199'], ['#e3a97a', '#9c6235'],
  ['#d7a6cf', '#93608b'], ['#8fcfc4', '#468a7e'], ['#d9cf7a', '#91882f'], ['#c3b4a5', '#7d6d5e'],
].map(([color, shade]) => ({ body: ROBOT, color: color!, shade: shade! }))

const hash = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** Each person look is one shape in its own colour, so the same list gives the choices for both. */
export const lookFrom = ({ shape, color, extra }: LookChoice): Look => ({
  body: HUMAN_LOOKS[shape]!.body, color: HUMAN_LOOKS[color]!.color, shade: HUMAN_LOOKS[color]!.shade, extra,
})

/** The choice that matches a character, as a starting point for changing it. */
export const choiceFrom = (look: Look): LookChoice => ({
  shape: Math.max(0, HUMAN_LOOKS.findIndex((l) => l.body === look.body)),
  color: Math.max(0, HUMAN_LOOKS.findIndex((l) => l.color === look.color)),
  extra: look.extra ?? 'none',
})

export function randomChoice(): LookChoice {
  const pick = (n: number) => Math.floor(Math.random() * n)
  return { shape: pick(LOOK_SHAPES), color: pick(LOOK_COLORS), extra: LOOK_EXTRAS[pick(LOOK_EXTRAS.length)]! }
}

/** Reads a character saved in this browser, or null if there isn't a valid one. */
export function parseChoice(json: string | null): LookChoice | null {
  try {
    const { shape, color, extra } = JSON.parse(json ?? 'null')
    return HUMAN_LOOKS[shape] && HUMAN_LOOKS[color] && LOOK_EXTRAS.includes(extra) ? { shape, color, extra } : null
  } catch {
    return null
  }
}

/**
 * Everyone's character. Each id has a preferred look and takes the next free one if it's gone, so every
 * client works out the same cast, and few people change character when someone comes or goes.
 * Characters people made for themselves replace theirs without changing anyone else's.
 */
export function castLooks(players: { id: string; bot: unknown; spectator: boolean; look?: LookChoice | null }[]): Map<string, Look> {
  const cast = new Map<string, Look>()
  for (const pool of [HUMAN_LOOKS, BOT_LOOKS]) {
    const group = players.filter((p) => !!p.bot === (pool === BOT_LOOKS))
    const taken = new Set<number>()
    // Seated players choose first, so a spectator never pushes one out of their look.
    for (const p of [...group.filter((p) => !p.spectator), ...group.filter((p) => p.spectator)]) {
      let i = hash(p.id) % pool.length
      if (taken.size < pool.length) while (taken.has(i)) i = (i + 1) % pool.length
      taken.add(i)
      cast.set(p.id, p.look ? lookFrom(p.look) : pool[i]!)
    }
  }
  return cast
}

/** For someone no longer in the room. */
export const strayLook = (id: string): Look => HUMAN_LOOKS[hash(id) % HUMAN_LOOKS.length]!
