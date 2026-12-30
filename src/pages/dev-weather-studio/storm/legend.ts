import { fieldLegend, legend, type FieldLegend } from '../fields/scales'
import type { RadarVolume } from '../radar-volume/types'
import { CLOUD_HEIGHT_STOPS } from '../satellite/types'
import { clipping, type Projection } from './projection'
import { REFLECTIVITY_STOPS } from './transfer'
import type { StormSettings } from './types'
import { isEstimated, stormWind, verticalScale } from './volume'
import { aboveWindCut, windLegend, windTime } from './wind'

export interface StormLegend {
  title: string
  /** Horizontal grid and vertical exaggeration. */
  detail: string
  simulated: string
  /** Absent for the plain cloud styles, which have no numeric scale. */
  scale: FieldLegend | null
  /** Share of the ramp, in percent, hidden by the threshold. */
  masked: number
  /** The arrows' title, or null when only the profile's provider and time apply. */
  wind: { title: string | null; provider: string; time: string } | null
}

const HUMIDITY_STOPS = fieldLegend('humidity')!.stops.map(({ value, color }) => [value, color] as const)

/** Place labels by value: the storm's scales are linear, unlike the map's threshold scales. */
function linear(stops: readonly (readonly [number, string])[], ticks: number[], label: string, unit: string) {
  const start = ticks[0]
  const span = ticks[ticks.length - 1] - start
  const shown = stops.filter(([value]) => value >= start)
  const scale = legend(
    label,
    unit,
    shown.map(([value]) => value),
    shown.map(([, color]) => color),
  )
  const position = (value: number) => ((value - start) / span) * 100
  const placed = scale.stops.map((stop) => ({ ...stop, position: position(stop.value) }))
  return { ...scale, stops: placed, ticks: ticks.map((value) => ({ value, position: position(value) })) }
}

/** What the 3D view's colours mean. The legend on the page and the scale drawn into exports share it. */
export function stormLegend(volume: RadarVolume, settings: StormSettings, p: Projection, gridKm: number): StormLegend {
  const satellite = !!volume.satellite
  const humidity = !!volume.atmosphere
  const paired = settings.cloudTops && volume.companion
  const colors =
    (satellite
      ? settings.satelliteStyle === 'height'
      : humidity
        ? settings.humidityStyle === 'humidity'
        : settings.style === 'reflectivity') || settings.section !== 'none'
  const style = settings.style === 'reflectivity' ? 'dBZ' : colors ? 'Clouds · section dBZ' : 'Cloud rendering'
  const estimate = isEstimated(volume) ? volume.estimate : null
  const period = estimate ? 'Est. ' + estimate.frame.accumulationHours + ' h' : volume.site
  const gaps = estimate?.missingRates
    ? estimate.missingRates === volume.width * volume.height
      ? ' · no rates'
      : ' · partial rates'
    : ''
  const threshold = satellite ? settings.minimumTopKm : humidity ? settings.humidityThreshold : settings.threshold
  const title = satellite
    ? volume.site + ' · Tops, km ASL'
    : humidity
      ? volume.site + ' · RH ≥ ' + threshold + '% · km ASL'
      : paired
        ? volume.site + (colors ? ' dBZ' : '') + ' + ' + paired.site + ' tops ' + paired.time.slice(11, 16) + 'Z'
        : period + ' · ' + style + gaps + (volume.datum === 'asl' ? ' · km ASL' : '')
  const start = threshold < 0 ? -10 : 0
  const scale = !colors
    ? null
    : satellite
      ? linear(CLOUD_HEIGHT_STOPS, [start, 5, 10, 15, 20], 'Cloud tops', 'km ASL')
      : humidity
        ? linear(HUMIDITY_STOPS, [start, 25, 50, 75, 100], 'Relative humidity', '%')
        : linear(REFLECTIVITY_STOPS, [start, 20, 40, 60, 80], 'Reflectivity', 'dBZ')
  const end = scale ? scale.ticks[scale.ticks.length - 1].value : 1
  const distance = (satellite || estimate ? '~' : '') + gridKm + ' km grid · '
  const field = settings.wind ? stormWind(volume) : null
  const source = field || (p.flightMix > 0.98 && volume.upperWind) || null
  return {
    title,
    detail: (settings.grid ? distance : '') + verticalScale(volume, settings.exaggeration) + '× height',
    simulated: [settings.rain ? 'rain' : '', settings.lightning ? 'lightning' : ''].filter(Boolean).join(' and '),
    scale,
    masked: scale ? Math.min(100, Math.max(0, ((threshold - start) / (end - start)) * 100)) : 0,
    wind: source && {
      title: field && windLegend(field, aboveWindCut(volume, field, clipping(volume, settings, p).max[2])).title,
      provider: source.provider,
      time: windTime(source.time),
    },
  }
}
