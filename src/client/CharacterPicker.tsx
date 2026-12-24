import { useState } from 'react'
import { LOOK_EXTRAS } from '../shared/constants'
import type { LookChoice } from '../shared/protocol'
import { Character } from './Scene'
import { HUMAN_LOOKS, choiceFrom, lookFrom, randomChoice, type Extra, type Look } from './looks'

const SHAPE_NAMES = ['Tuft', 'Cat', 'Round', 'Pointy ears', 'Pear', 'Horns', 'Curly', 'Cone']
const COLOR_NAMES = ['Orange', 'Pink', 'Amber', 'Blue', 'Purple', 'Green', 'Yellow', 'Red']
const EXTRA_NAMES: Record<Extra, string> = {
  none: 'Nothing', glasses: 'Glasses', eyepatch: 'Eyepatch', bowTie: 'Bow tie', topHat: 'Top hat', partyHat: 'Party hat',
}

/** Your character in the lobby, with a button to change its shape, colour and what it's wearing. */
export function CharacterPicker({ look, onChange }: { look: Look; onChange: (c: LookChoice) => void }) {
  const [open, setOpen] = useState(false)
  const now = choiceFrom(look)
  // Shapes are shown bare, since a hat hides the ears.
  const options = (label: string, items: { name: string; choice: LookChoice }[], selected: number) => (
    <div className="picker-row">
      <span className="muted small">{label}</span>
      <div className="picker-options" role="group" aria-label={label}>
        {items.map(({ name, choice }, i) => (
          <button key={name} type="button" aria-label={name} title={name} aria-pressed={i === selected} onClick={() => onChange(choice)}>
            {label === 'Color' ? <span className="swatch" style={{ background: HUMAN_LOOKS[i]!.color }} /> : <Character look={lookFrom(label === 'Shape' ? { ...choice, extra: 'none' } : choice)} />}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div className="picker">
      <div className="picker-head">
        <div className="picker-me"><Character look={look} flip /></div>
        <h2>Your character</h2>
        {open && <button type="button" className="small-btn" onClick={() => onChange(randomChoice())}>Surprise me</button>}
        <button type="button" className="small-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Done' : 'Customize'}</button>
      </div>
      {open && (
        <>
          {options('Shape', SHAPE_NAMES.map((name, shape) => ({ name, choice: { ...now, shape } })), now.shape)}
          {options('Color', COLOR_NAMES.map((name, color) => ({ name, choice: { ...now, color } })), now.color)}
          {options('Wearing', LOOK_EXTRAS.map((extra) => ({ name: EXTRA_NAMES[extra], choice: { ...now, extra } })), LOOK_EXTRAS.indexOf(now.extra))}
        </>
      )}
    </div>
  )
}
