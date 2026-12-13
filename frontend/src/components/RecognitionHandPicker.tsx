import { useId } from 'react'
import type { RecognitionHand } from '../lib/vision'

interface Props {
  value: RecognitionHand
  disabled?: boolean
  onChange: (hand: RecognitionHand) => void
}

export default function RecognitionHandPicker({ value, onChange, disabled }: Props) {
  const group = useId()
  return (
    <fieldset disabled={disabled} className="mb-3 flex flex-wrap items-center gap-2">
      <legend className="sr-only">Tay nhận diện</legend>
      {([['Left', 'Tay trái'], ['Right', 'Tay phải']] as const).map(([hand, label]) => (
        <label key={hand} className="cursor-pointer">
          <input
            name={group}
            type="radio"
            value={hand}
            className="peer sr-only"
            checked={value === hand}
            onChange={() => onChange(hand)}
          />
          <span className="block rounded-full border border-slate-700 px-3 py-1.5 text-sm text-slate-300 peer-checked:border-amber-300/60 peer-checked:bg-amber-200/15 peer-checked:text-amber-100 peer-focus-visible:outline-2 peer-focus-visible:outline-amber-200">
            {label}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
