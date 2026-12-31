/**
 * The light and weather a page shows (`src/lib/engines/conditions.ts`): when (now, with the real sun over the place, the
 * page's own light, a time of day on a date, dusk or night), the weather, the clouds in clear weather and how far one can see. Opt-in: a page passes its value and
 * the name of its own light, and keeps the value in this browser with `useStoredConditions`. The weather, cloud and
 * visibility steps and their wording are the road view's (View options), so the two read alike.
 */

import { useCallback, useEffect, useState } from 'react'
import {
  CONDITION_CLOUDS,
  CONDITION_TIMES,
  CONDITION_VISIBILITY,
  CONDITION_WEATHER,
  lightAt,
  NOW_STEP_MS,
  parseConditions,
  STATED_SUNS,
  sunChosen,
  sunFor,
  sunKey,
  type Conditions,
} from '@/lib/engines/conditions'
import { localDate, siteZone } from '@/lib/engines/environment'
import { cn } from '@/lib/utils'
import { FORM_INPUT_CLASS, FormField, SelectField } from './form-field'

/** This moment, taken again every `NOW_STEP_MS` while `running`: for a page showing the sun as it stands now. */
export function useNow(running: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!running) return
    const tick = () => setNow(new Date())
    // The moment it starts running, then every step.
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, NOW_STEP_MS)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [running])
  return now
}

export function ConditionsFields({
  value,
  onChange,
  pageLightLabel,
  place,
  className,
}: {
  value: Conditions
  onChange: (value: Conditions) => void
  /** The page's own light, named as the person knows it ("Morning sun, the ride's own"). */
  pageLightLabel: string
  /** Where the page's light falls: says where its sun stands now or at the time and date chosen, under the choices. */
  place?: { lng: number; lat: number }
  className?: string
}) {
  const set = (patch: Partial<Conditions>) => onChange({ ...value, ...patch })
  const isNow = value.sun.kind === 'now'
  const now = useNow(isNow && place !== undefined)
  const clock = value.sun.kind === 'clock' ? value.sun : null
  const timed = value.sun.kind === 'now' ? value.sun : clock
  // The visibility kept may be the page's own, between the road view's steps.
  const visibility = CONDITION_VISIBILITY.some((entry) => entry.value === value.visibilityKm)
    ? CONDITION_VISIBILITY
    : [...CONDITION_VISIBILITY, { value: value.visibilityKm, label: `${value.visibilityKm} km` }].sort(
        (a, b) => b.value - a.value,
      )
  return (
    <div className={cn('grid grid-cols-2 gap-x-2 gap-y-2', className)} role="group" aria-label="Light and weather">
      <SelectField
        label="Light"
        value={sunKey(value.sun)}
        onValueChange={(next) => set({ sun: sunChosen(next, value.sun) })}
      >
        <option value="now">Now</option>
        <option value="page">{pageLightLabel}</option>
        {CONDITION_TIMES.map((entry) => (
          <option key={entry.value} value={`clock:${entry.value}`}>
            {entry.label}
          </option>
        ))}
        {Object.entries(STATED_SUNS).map(([id, sun]) => (
          <option key={id} value={`stated:${id}`}>
            {sun.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Weather"
        value={value.weather}
        onValueChange={(next) => set({ weather: CONDITION_WEATHER.find((entry) => entry.id === next)?.id ?? 'clear' })}
      >
        {CONDITION_WEATHER.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Clouds"
        value={String(value.cloudCover)}
        disabled={value.weather !== 'clear'}
        onValueChange={(next) => set({ cloudCover: Number(next) })}
      >
        {CONDITION_CLOUDS.map((entry) => (
          <option key={entry.value} value={String(entry.value)}>
            {entry.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Visibility"
        value={String(value.visibilityKm)}
        onValueChange={(next) => set({ visibilityKm: Number(next) })}
      >
        {visibility.map((entry) => (
          <option key={entry.value} value={String(entry.value)}>
            {entry.label}
          </option>
        ))}
      </SelectField>
      {clock && (
        <FormField
          label="Date"
          description="Moves the sun only: nothing else follows the season."
          className="col-span-2"
        >
          <input
            type="date"
            className={FORM_INPUT_CLASS}
            value={clock.date ?? localDate(now, place && siteZone(clock.timeZone, place))}
            onChange={(event) => {
              const sun = { ...clock, date: event.target.value }
              // Cleared, it is today again, whichever day that is.
              if (!sun.date) delete (sun as { date?: string }).date
              set({ sun })
            }}
          />
        </FormField>
      )}
      {place && timed && (
        <p className="col-span-2 text-xs text-muted-foreground">{lightAt(sunFor(timed, place, now))}</p>
      )}
    </div>
  )
}

/**
 * Conditions kept in this browser under `storageKey`, `fallback` until the person chooses. Storage that is unavailable
 * leaves the choice for this session.
 */
export function useStoredConditions(
  storageKey: string,
  fallback: Conditions,
): [Conditions, (value: Conditions) => void] {
  const [conditions, setConditions] = useState<Conditions>(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? parseConditions(JSON.parse(raw), fallback) : fallback
    } catch {
      return fallback
    }
  })
  const choose = useCallback(
    (value: Conditions) => {
      setConditions(value)
      try {
        localStorage.setItem(storageKey, JSON.stringify(value))
      } catch {
        /* The choice still holds for this session. */
      }
    },
    [storageKey],
  )
  return [conditions, choose]
}
