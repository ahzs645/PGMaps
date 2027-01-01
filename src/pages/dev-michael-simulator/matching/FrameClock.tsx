import { useState } from 'react'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'
import { FILM_DURATION } from '../core/trip'
import { exactTime, parseFilmTime } from './camera'

/** Keyed by the current time. Seeking through the timeline drops the previous draft. */
export function FrameClock({ shown, go }: { shown: string; go: (time: number) => void }) {
  const [draft, set] = useState(shown)
  const time = parseFilmTime(draft)
  const hint = 'Enter minutes and seconds or seconds up to ' + exactTime(FILM_DURATION) + '.'
  const apply = () => {
    set(shown)
    if (time !== null) go(time)
  }
  return (
    <input
      className={cn(FORM_INPUT_CLASS, 'w-full max-w-[7rem] py-0.5 text-center tabular-nums')}
      type="text"
      value={draft}
      aria-label="Jump to film time"
      aria-invalid={time === null}
      title={hint}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        set(event.target.value)
        event.target.setCustomValidity(parseFilmTime(event.target.value) === null ? hint : '')
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          if (event.currentTarget.reportValidity()) apply()
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          set(shown)
          event.currentTarget.setCustomValidity('')
        }
      }}
      onBlur={(event) => {
        event.currentTarget.setCustomValidity('')
        if (draft !== shown) apply()
      }}
    />
  )
}
