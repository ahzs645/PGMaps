import { describe, expect, it, vi } from 'vitest'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import {
  chooseLayer,
  chooseModel,
  chooseOpacity,
  choiceModel,
  choiceOpacity,
  createForecastStore,
  INITIAL_FORECAST_CHOICE,
  shownTime,
  stepTime,
} from '../src/weather/forecastChoice'
import { mapRendered, onMapRendered } from '../src/weather/mapRendered'
import { clearLabelAnchors, fetchLabelAnchor, labelAnchor } from '../src/maps/labelAnchor'
import { localStyle } from '@/lib/fieldNotes/streetStyle'
import { onlineStyle } from '../src/basemap/styles'

const times = ['2026-12-20T00:00:00Z', '2026-12-20T01:00:00Z', '2026-12-20T02:00:00Z', '2026-12-20T03:00:00Z']

describe('kept temperature display', () => {
  it('keeps air or feels-like and drops anything else', () => {
    const kept = parseAppState(serializeAppState({ ...EMPTY_STATE, temperatureDisplay: 'feels-like' }))
    expect(kept.temperatureDisplay).toBe('feels-like')
    const junk = parseAppState(JSON.stringify({ ...EMPTY_STATE, temperatureDisplay: 'humidex' }))
    expect(junk.temperatureDisplay).toBeUndefined()
    expect(parseAppState(serializeAppState(EMPTY_STATE)).temperatureDisplay).toBeUndefined()
  })
})

describe('the forecast choice', () => {
  it('follows the present until a time is picked, and keeps a pick the run still has', () => {
    const now = Date.parse('2026-12-20T01:20:00Z')
    expect(shownTime(times, INITIAL_FORECAST_CHOICE, now)).toBe('2026-12-20T01:00:00Z')
    const picked = { ...INITIAL_FORECAST_CHOICE, time: '2026-12-20T03:00:00Z' }
    expect(shownTime(times, picked, now)).toBe('2026-12-20T03:00:00Z')
    // A new run without the picked hour shows the nearest it has.
    expect(shownTime(['2026-12-20T06:00:00Z', '2026-12-20T09:00:00Z'], picked, now)).toBe('2026-12-20T06:00:00Z')
    expect(shownTime([], picked, now)).toBeNull()
  })

  it('steps within the run', () => {
    expect(stepTime(times, '2026-12-20T01:00:00Z', 1)).toBe('2026-12-20T02:00:00Z')
    expect(stepTime(times, '2026-12-20T03:00:00Z', 5)).toBe('2026-12-20T03:00:00Z')
    expect(stepTime(times, null, -1)).toBe('2026-12-20T00:00:00Z')
  })

  it('keeps a model the next field has, and falls back to the field’s first', () => {
    const gdps = chooseModel(INITIAL_FORECAST_CHOICE, 'GDPS')
    expect(choiceModel(chooseLayer(gdps, 'gusts'))).toBe('GDPS')
    const smoke = chooseLayer(gdps, 'pm25')
    expect(choiceModel(smoke)).toBe('RAQDPS')
    // Back to temperature, the model asked for returns.
    expect(choiceModel(chooseLayer(smoke, 'temperature'))).toBe('GDPS')
  })

  it('keeps an opacity per field, defaulting to the catalogue’s', () => {
    expect(choiceOpacity(INITIAL_FORECAST_CHOICE)).toBe(1)
    expect(choiceOpacity(chooseLayer(INITIAL_FORECAST_CHOICE, 'snowDepth'))).toBe(0.8)
    const faded = chooseOpacity(INITIAL_FORECAST_CHOICE, 0.456)
    expect(choiceOpacity(faded)).toBe(0.46)
    expect(choiceOpacity(chooseLayer(faded, 'cloud'))).toBe(1)
    expect(choiceOpacity(chooseOpacity(faded, 3))).toBe(1)
  })

  it('tells its listeners of a change, and not of a choice that stays', () => {
    const store = createForecastStore()
    const listener = vi.fn()
    const stop = store.subscribe(listener)
    store.set((current) => chooseLayer(current, 'temperature'))
    expect(listener).not.toHaveBeenCalled()
    store.set((current) => ({ ...current, on: true }))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.get().on).toBe(true)
    stop()
    store.set((current) => ({ ...current, on: false }))
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('passes the map’s fully rendered moment to whoever waits', () => {
    const listener = vi.fn()
    const stop = onMapRendered(listener)
    mapRendered()
    stop()
    mapRendered()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('the forecast under the basemap labels', () => {
  it('finds the first label layer of a local style, the hybrid places raster, or none', () => {
    const local = localStyle('file:///map.pmtiles', 'file:///area/', false) as {
      layers: { id: string; type: string }[]
    }
    const anchor = labelAnchor(local)
    expect(local.layers.find((l) => l.id === anchor)?.type).toBe('symbol')
    expect(local.layers.findIndex((l) => l.id === anchor)).toBe(local.layers.findIndex((l) => l.type === 'symbol'))
    expect(labelAnchor(onlineStyle('hybrid'))).toBe('reference')
    expect(labelAnchor(onlineStyle('satellite'))).toBeUndefined()
    expect(labelAnchor('https://example.com/style.json')).toBeUndefined()
  })

  it('reads a URL style once, and a failed read is not kept', async () => {
    clearLabelAnchors()
    const style = {
      layers: [
        { id: 'bg', type: 'background' },
        { id: 'roads', type: 'line' },
        { id: 'water_name', type: 'symbol' },
      ],
    }
    const ok = vi.fn(async () => new Response(JSON.stringify(style)))
    expect(await fetchLabelAnchor('https://a/style', ok as typeof fetch)).toBe('water_name')
    expect(await fetchLabelAnchor('https://a/style', ok as typeof fetch)).toBe('water_name')
    expect(ok).toHaveBeenCalledTimes(1)
    const down = vi.fn(async () => {
      throw Error('offline')
    })
    expect(await fetchLabelAnchor('https://b/style', down as typeof fetch)).toBeNull()
    expect(await fetchLabelAnchor('https://b/style', ok as typeof fetch)).toBe('water_name')
  })
})
