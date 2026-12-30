import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { dateLabel, HOUR } from '../time'
import { cityForecastHours, cityForecastUrl, type CityForecastHour, type ForecastMode } from './forecastInput'
import type { CityLocation, CityScenario } from './types'

interface Props {
  location: CityLocation
  mode: ForecastMode
  onApply: (values: Partial<CityScenario>, stamp: string) => void
}

type State =
  | { type: 'idle' | 'loading' }
  | { type: 'error'; message: string }
  | { type: 'ready'; hours: CityForecastHour[]; loaded: number; index: number }

function Picker({ location, mode, onApply }: Props) {
  const [state, setState] = useState<State>({ type: 'idle' })
  const active = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )

  async function load() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    const timer = setTimeout(() => controller.abort(), 15_000)
    setState({ type: 'loading' })
    let message = 'Cannot reach Open-Meteo. Check the connection and retry.'
    try {
      const response = await fetch(cityForecastUrl(location), { signal, cache: 'no-store' })
      if (!response.ok) {
        message =
          response.status === 429
            ? 'Open-Meteo is rate-limiting requests. Try again later.'
            : `Forecast unavailable (HTTP ${response.status}). Try again later.`
        throw new Error(message)
      }
      message = 'No current hourly data for this site. Try again later.'
      const payload: unknown = await response.json()
      signal.throwIfAborted()
      const loaded = Date.now()
      const hours = cityForecastHours(payload, mode, loaded)
      setState({ type: 'ready', hours, loaded, index: 0 })
    } catch {
      if (active.current === controller)
        setState({
          type: 'error',
          message: signal.aborted ? 'Open-Meteo timed out. Try again later.' : message,
        })
    } finally {
      clearTimeout(timer)
      if (active.current === controller) active.current = null
    }
  }

  const rain = mode === 'rain'
  const ready = state.type === 'ready'
  const busy = state.type === 'loading'
  const slot = ready ? state.hours[state.index] : undefined
  function apply() {
    if (!ready || !slot?.values) return
    if (Date.now() - state.loaded >= HOUR) {
      setState({ type: 'error', message: 'Forecast loaded over an hour ago. Refresh before applying.' })
      return
    }
    onApply(slot.values, (rain ? '1 h ending ' : '') + dateLabel(slot.time, 'utc'))
  }

  return (
    <div className="space-y-1.5 text-[11px] text-muted-foreground" role="group" aria-label="City forecast">
      <div className="flex items-center justify-between gap-2">
        <span>
          <ExternalLink href="https://open-meteo.com/en/docs">Open-Meteo</ExternalLink>
          {ready && ' · Best match'}
        </span>
        <TextButton onClick={load} disabled={busy}>
          {busy ? 'Loading…' : ready ? 'Refresh' : state.type === 'error' ? 'Retry forecast' : 'Use forecast'}
        </TextButton>
      </div>
      {state.type === 'idle' && <p>Sends city centre coordinates for a 24-hour forecast.</p>}
      {state.type === 'error' && <InlineAlert tone="warning">{state.message}</InlineAlert>}
      {ready && slot && (
        <>
          <SelectField
            label={rain ? 'Rain hour ending (UTC)' : 'Wind at 10 m (UTC)'}
            className="h-8 w-full rounded-md border border-input bg-secondary px-2 text-xs tabular-nums text-foreground"
            value={state.index}
            onChange={(event) => setState({ ...state, index: Number(event.target.value) })}
          >
            {state.hours.map((hour, i) => (
              <option value={i} key={hour.time}>
                {hour.label}
              </option>
            ))}
          </SelectField>
          {slot.warning && <InlineAlert tone="warning">{slot.warning}</InlineAlert>}
          <div className="flex items-center justify-between gap-2">
            <p>
              {rain ? 'Rain plus showers over the preceding hour.' : 'Wind at the selected hour.'} One regional value
              applies across the square.
            </p>
            <Button type="button" size="sm" onClick={apply} disabled={!slot.values}>
              Apply
            </Button>
          </div>
          <p>
            Retrieved{' '}
            <time dateTime={new Date(state.loaded).toISOString()}>{dateLabel(state.loaded, 'utc', 'short')} UTC</time>
            {' · '}
            <ExternalLink href="https://creativecommons.org/licenses/by/4.0/" className="text-[11px]">
              CC BY 4.0
            </ExternalLink>
          </p>
        </>
      )}
    </div>
  )
}

/** Reset synchronously on a different site, even while a request is pending. */
export function CityForecast(props: Props) {
  const {
    location: { lat, lng },
    mode,
  } = props
  return <Picker key={`${lat}/${lng}/${mode}`} {...props} />
}
