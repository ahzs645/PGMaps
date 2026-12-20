/**
 * What the reader has chosen to see of the forecast on Field's map: on or off, the field, the model, the valid
 * time and each field's opacity. One small store for the session, read by the Layers sheet's controls and by the
 * map's raster, so neither threads it through the app. Pure: no React Native, no network, no clock (the caller
 * passes `now`).
 */
import {
  FORECAST_LAYERS,
  isForecastLayerKey,
  isForecastModelKey,
  modelFor,
  nearestValidTime,
  type ForecastLayerKey,
  type ForecastModelKey,
} from '@/lib/weather/forecastLayers'

export interface ForecastChoice {
  on: boolean
  layer: ForecastLayerKey
  /** The model asked for; a field it does not draw falls back to the field's first (`modelFor`). */
  model: ForecastModelKey
  /** A valid time picked by hand, or null to follow the one nearest the present. */
  time: string | null
  /** Opacity the reader set per field, 0 to 1; a field not set takes its catalogue default. */
  opacity: Partial<Record<ForecastLayerKey, number>>
}

export const INITIAL_FORECAST_CHOICE: ForecastChoice = {
  on: false,
  layer: 'temperature',
  model: 'HRDPS',
  time: null,
  opacity: {},
}

/** The model the map draws for the choice. */
export const choiceModel = (choice: ForecastChoice) => modelFor(choice.layer, choice.model)

/**
 * Field draws the forecast above the basemap's labels (its layers sit in the app's own bands, `maps/layerOrder.ts`),
 * so a field the catalogue shows at 100% would hide the map and every place name: a field not set starts at most
 * this opaque. The reader's slider still goes to 100%.
 */
export const FIELD_DEFAULT_OPACITY = 0.75

export const choiceOpacity = (choice: ForecastChoice) =>
  choice.opacity[choice.layer] ?? Math.min(FIELD_DEFAULT_OPACITY, FORECAST_LAYERS[choice.layer].opacity)

/** The valid time to draw: the one picked when the run still has it, else the nearest the present (or the pick). */
export function shownTime(times: readonly string[], choice: ForecastChoice, now: number): string | null {
  if (!times.length) return null
  if (choice.time && times.includes(choice.time)) return choice.time
  return nearestValidTime(times, choice.time ?? now)
}

/** The time `steps` valid times on from the one shown, held to the run's ends. */
export function stepTime(times: readonly string[], shown: string | null, steps: number): string | null {
  if (!times.length) return null
  const index = shown ? Math.max(0, times.indexOf(shown)) : 0
  return times[Math.min(times.length - 1, Math.max(0, index + steps))]
}

/**
 * The choice after picking another field. A model the new field has is kept; the time stays as picked, so the
 * map shows the same moment where the new field has it.
 */
export function chooseLayer(choice: ForecastChoice, layer: ForecastLayerKey): ForecastChoice {
  return layer === choice.layer ? choice : { ...choice, layer }
}

export function chooseModel(choice: ForecastChoice, model: ForecastModelKey): ForecastChoice {
  return model === choice.model ? choice : { ...choice, model }
}

export function chooseOpacity(choice: ForecastChoice, opacity: number): ForecastChoice {
  const value = Math.min(1, Math.max(0, Math.round(opacity * 100) / 100))
  return { ...choice, opacity: { ...choice.opacity, [choice.layer]: value } }
}

/**
 * The part of the choice Field keeps in its state document (`AppState.forecast`): the field, the model and each
 * field's opacity. Not whether it is on (it needs a connection) and not the hour, which follows the present.
 */
export interface StoredForecast {
  layer: ForecastLayerKey
  model: ForecastModelKey
  opacity?: Partial<Record<ForecastLayerKey, number>>
}

export function storedForecast(choice: ForecastChoice): StoredForecast {
  return {
    layer: choice.layer,
    model: choice.model,
    ...(Object.keys(choice.opacity).length ? { opacity: choice.opacity } : {}),
  }
}

/** A kept choice, checked: an unknown field or model drops the whole of it, an unreadable opacity only itself. */
export function readStoredForecast(raw: unknown): StoredForecast | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  if (!isForecastLayerKey(r.layer) || !isForecastModelKey(r.model)) return undefined
  const opacity: Partial<Record<ForecastLayerKey, number>> = {}
  if (r.opacity && typeof r.opacity === 'object' && !Array.isArray(r.opacity))
    for (const [key, value] of Object.entries(r.opacity))
      if (isForecastLayerKey(key) && typeof value === 'number' && value >= 0 && value <= 1) opacity[key] = value
  return { layer: r.layer, model: r.model, ...(Object.keys(opacity).length ? { opacity } : {}) }
}

/** The choice with a kept one applied; whether it is on and the hour stay as they are. */
export function withStoredForecast(choice: ForecastChoice, stored: StoredForecast | undefined): ForecastChoice {
  if (!stored) return choice
  return { ...choice, layer: stored.layer, model: stored.model, opacity: stored.opacity ?? {} }
}

/** Whether two choices differ in what is kept. */
export function storedChanged(a: ForecastChoice, b: ForecastChoice): boolean {
  return a.layer !== b.layer || a.model !== b.model || JSON.stringify(a.opacity) !== JSON.stringify(b.opacity)
}

type Listener = () => void

/** A store for one choice: `get`, `set` (a value or an edit) and `subscribe`, the shape `useSyncExternalStore` takes. */
export function createForecastStore(initial: ForecastChoice = INITIAL_FORECAST_CHOICE) {
  let value = initial
  const listeners = new Set<Listener>()
  return {
    get: () => value,
    set(next: ForecastChoice | ((current: ForecastChoice) => ForecastChoice)) {
      const changed = typeof next === 'function' ? next(value) : next
      if (changed === value) return
      value = changed
      for (const listener of listeners) listener()
    },
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type ForecastStore = ReturnType<typeof createForecastStore>
