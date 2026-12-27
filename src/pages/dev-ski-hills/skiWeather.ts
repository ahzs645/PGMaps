import { hillWarnings, snowForecast, type Location } from '@/lib/weather/skiConditions'
import { skiMaps, type SkiMapId } from './skiDestinations'
import type { SkiHill } from './skiHill'
import { operators } from './snowReports'

export const resorts = Object.values(skiMaps)
export const centres = resorts.map((hill) => hill.forecastPoint)

/** Each resort has the same requests. Never send a visitor's coordinates or a trail name.
 * Sample the low and high lift stations in addition to the centre on larger hills.
 * Different requests can resolve to the same GEM grid point. */
export function skiWeather(id: SkiMapId, hill: SkiHill, now: number) {
  if (id !== hill.id) throw Error('Wrong trail map for this forecast.')
  const { forecastPoint } = skiMaps[id]
  const samples: Location[] = [forecastPoint]
  const ends = hill.lifts.flatMap((l) => [l.line[0], l.line[l.line.length - 1]]).sort((a, b) => a[2] - b[2])
  for (const pt of [ends[0], ends[ends.length - 1]]) {
    if (!pt || samples.some(([x, y]) => Math.hypot((x - pt[0]) * 67, (y - pt[1]) * 111) < 1)) continue
    samples.push([pt[0], pt[1]])
  }
  return {
    operator: operators[id],
    forecast: snowForecast(samples),
    warnings: hillWarnings(forecastPoint, now),
  }
}
