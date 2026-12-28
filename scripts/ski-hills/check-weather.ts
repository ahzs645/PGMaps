/** Manual live smoke test for public weather APIs only. Never requests resort pages. */
import { readFileSync } from 'node:fs'
import { centres, resorts, skiWeather } from '../../src/pages/dev-ski-hills/skiWeather'
import {
  depthTrend,
  FORECAST_HOURS,
  hourIndex,
  seasonSnow,
  snowfall,
  snowForecast,
  type WeatherRequest,
} from '../../src/lib/weather/skiConditions'

async function check<T>(name: string, request: WeatherRequest<T>, describe: (data: T) => string) {
  try {
    const response = await fetch(request.url, { signal: AbortSignal.timeout(60000) })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    console.log(name, describe(request.read(await response.json())))
  } catch (error) {
    process.exitCode = 1
    console.error(name, error instanceof Error ? error.message : String(error))
  }
}

const now = Date.now()
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Vancouver' }).format(now)
for (const { id } of resorts) {
  const hill = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/' + id + '.json', 'utf8'))
  const source = skiWeather(id, hill, now)
  await check(id + ' forecast', source.forecast, (points) => {
    const coverage = points.map((p) => {
      const index = hourIndex(p, now)
      if (index < 0) throw Error('No current hour')
      const complete = p.hours
        .slice(index, index + FORECAST_HOURS)
        .filter((h) => Object.values(h).every((v) => v !== null)).length
      const days = depthTrend(p, index).filter((d) => d.value !== null).length
      if (complete !== FORECAST_HOURS || days !== 30 || snowfall(p, index, 168) === null) process.exitCode = 1
      return complete + '/168 hours, ' + days + '/30 depth days'
    })
    return coverage.join(' | ')
  })
  await check(id + ' ECCC', source.warnings, (alerts) => alerts.length + ' active alerts')
}
await check('Snowfall comparison', snowForecast(centres, 3), (points) => {
  for (const p of points) if (snowfall(p, hourIndex(p, now), 72) === null) throw Error('Incomplete 72-hour total')
  return points.length + ' hills'
})
for (let previous = 0; previous < 4; previous++) {
  const season = seasonSnow(centres, today, previous)
  if (season)
    await check(season.season, season, (totals) => {
      if (totals.includes(null)) throw Error('Incomplete winter totals')
      return totals.length + ' hills through ' + season.through
    })
}
