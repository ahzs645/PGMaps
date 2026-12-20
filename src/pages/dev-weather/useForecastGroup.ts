/**
 * The weather page's Forecast group: whether it is on, the field, the model, the valid time (following the present
 * until one is picked), each field's opacity, the timeline's player, and the point the weather chart is for. Holds
 * the last request that had its times while the next field's or model's are read, so the map never goes blank.
 */
import { useCallback, useMemo, useState } from 'react'
import {
  FORECAST_LAYERS,
  forecastRequestKey,
  forecastSource,
  modelFor,
  nearestValidTime,
  type ForecastLayerKey,
  type ForecastModelKey,
  type ForecastRequest,
} from '@/lib/weather/forecastLayers'
import { useNow } from '@/components/ui/light-conditions'
import { DEFAULT_POINT_MODEL, type PointModelKey } from '@/lib/weather/pointForecast'
import { useForecastTimes, usePointForecast } from './forecastData'
import type { ForecastLayerRequest } from './WeatherMapLayers'

export function useForecastGroup() {
  const [on, setOn] = useState(false)
  const [layer, setLayer] = useState<ForecastLayerKey>('temperature')
  const [wantedModel, setModel] = useState<ForecastModelKey>('HRDPS')
  const [picked, setPicked] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [opacities, setOpacities] = useState<Partial<Record<ForecastLayerKey, number>>>({})
  const model = modelFor(layer, wantedModel)
  const source = forecastSource(layer, model)
  const times = useForecastTimes(on && source ? source.layer : null)
  const ready = !!source && times.layer === source.layer
  const axis = useMemo(() => (ready ? times.times : []), [ready, times.times])

  // The picked hour while the run has it, else the hour nearest the present (or the pick).
  const now = useNow(on && picked === null)
  const time = axis.length
    ? picked && axis.includes(picked)
      ? picked
      : nearestValidTime(axis, picked ?? now.getTime())
    : null
  const frame = time ? axis.indexOf(time) : 0
  // Pinned to the run the times were read from (`forecastTileUrl`), so the tiles match the label.
  const run = ready ? times.run : null
  const fresh: ForecastRequest | null = on && time ? { layer, model, time, run } : null
  const [held, setHeld] = useState<ForecastRequest | null>(null)
  if (fresh && (!held || forecastRequestKey(fresh) !== forecastRequestKey(held))) setHeld(fresh)
  const request = on ? (fresh ?? held) : null
  const opacity = opacities[layer] ?? FORECAST_LAYERS[layer].opacity
  const nextTime = axis.length ? axis[(frame + 1) % axis.length] : null
  const map: ForecastLayerRequest | undefined = on
    ? {
        request,
        opacity,
        next: request && nextTime && nextTime !== time ? { layer, model, time: nextTime, run } : null,
      }
    : undefined

  // The weather chart: a point picked on the map, and the Open-Meteo model it is drawn from.
  const [point, setPoint] = useState<[number, number] | null>(null)
  const [picking, setPicking] = useState(false)
  const [chartModel, setChartModel] = useState<PointModelKey>(DEFAULT_POINT_MODEL)
  const chart = usePointForecast(point, chartModel)
  // Stable, so the map's click listener is not replaced on every render while picking.
  const choosePoint = useCallback((next: [number, number] | null) => {
    setPoint(next)
    setPicking(false)
  }, [])
  const stopPicking = useCallback(() => setPicking(false), [])

  return {
    on,
    setOn: (next: boolean) => {
      setOn(next)
      if (!next) setPlaying(false)
    },
    layer,
    setLayer,
    model,
    setModel,
    source,
    times,
    axis,
    time,
    frame,
    following: picked === null,
    onFrame: (index: number) => setPicked(axis[index] ?? null),
    followNow: () => setPicked(null),
    playing,
    setPlaying,
    opacity,
    setOpacity: (value: number) => setOpacities((current) => ({ ...current, [layer]: value })),
    /** The map is a step behind the choice while the next field's or model's times are read. */
    lagging: on && !fresh && !!held,
    map,
    point,
    setPoint: choosePoint,
    picking,
    setPicking,
    stopPicking,
    chartModel,
    setChartModel,
    chart,
  }
}

export type ForecastGroup = ReturnType<typeof useForecastGroup>
