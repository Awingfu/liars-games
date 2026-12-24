import { describe, expect, it } from 'vitest'
import { LOOK_COLORS, LOOK_SHAPES } from '../shared/constants'
import { BOT_LOOKS, HUMAN_LOOKS, castLooks, choiceFrom, lookFrom, parseChoice } from './looks'

const player = (id: string, bot: string | null = null, spectator = false) => ({ id, bot, spectator })

describe('castLooks', () => {
  it('gives a full table of 8 distinct characters', () => {
    const ids = Array.from({ length: 8 }, (_, i) => player(`player-${i}`))
    expect(new Set(castLooks(ids).values()).size).toBe(8)
  })

  it('gives bots robot looks', () => {
    const cast = castLooks([player('a'), player('b', 'hard')])
    expect(BOT_LOOKS).toContain(cast.get('b'))
    expect(BOT_LOOKS).not.toContain(cast.get('a'))
  })

  it('still casts everyone when a room has more people than looks', () => {
    const ids = Array.from({ length: 20 }, (_, i) => player(`p${i}`, null, i > 7))
    expect(castLooks(ids).size).toBe(20)
  })

  it('does not let spectators change who the seated players are', () => {
    const seated = [player('x'), player('y')]
    const alone = castLooks(seated)
    const watched = castLooks([player('w', null, true), ...seated])
    for (const { id } of seated) expect(watched.get(id)).toBe(alone.get(id))
  })
})

describe('chosen characters', () => {
  const look = { shape: 2, color: 6, extra: 'glasses' } as const

  it('has a drawing for every shape and colour the server accepts', () => {
    expect(HUMAN_LOOKS).toHaveLength(LOOK_SHAPES)
    expect(HUMAN_LOOKS).toHaveLength(LOOK_COLORS)
  })

  it('replaces your character and nobody else\'s', () => {
    const before = castLooks([player('a'), player('b')])
    const after = castLooks([{ ...player('a'), look }, player('b')])
    expect(after.get('a')).toEqual(lookFrom(look))
    expect(after.get('b')).toBe(before.get('b'))
  })

  it('converts back to the same choice', () => expect(choiceFrom(lookFrom(look))).toEqual(look))

  it('ignores a saved character that is missing, broken or out of range', () => {
    expect(parseChoice(JSON.stringify(look))).toEqual(look)
    for (const bad of [null, '{', 'null', '{"shape":99,"color":0,"extra":"none"}', '{"shape":0,"color":0,"extra":"sword"}'])
      expect(parseChoice(bad)).toBeNull()
  })
})
