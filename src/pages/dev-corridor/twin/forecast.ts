/** The weather forecasts that were out at each replay's now, joined to the station records they carry on from. */
import { valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import type { Forecast, Point, Station, Weather } from './model'

const HOUR = 3_600_000
/** What the replay's file holds of a run: one value for each hour the model wrote, counted from the run's start. */
type Columns<T> = Record<keyof Weather, T>
interface RawRun {
  model: string
  /** When the run started, and when the last of its files was in the public archive. UTC. */
  run: string
  out: string
  /** Degrees. */
  cell: number
  leads: number[]
}
export interface RawForecast {
  best: RawRun & {
    stations: Record<
      string,
      Columns<number[]> & { gust?: number[]; point: Point; km: number; ground: number; height: number }
    >
  }
  /** The ensemble. Where only a station's rain is read by the models, only its rain is kept. */
  runs: RawRun & { count: number; stations: Record<string, Partial<Columns<number[][]>> & { rain: number[][] }> }
}

const hourly = (count: number) => Array.from({ length: count }, (_, i) => i + 1)
/** A model's values at every hour after now: straight between the hours it wrote. */
export const between = (at: readonly number[], values: readonly number[], count: number): WatchSample[] => {
  const known = at.map((time, i): WatchSample => [time, values[i]])
  return hourly(count).map((time) => [time, valueAt(known, time)])
}
/** The same for a bearing, the short way round. */
export function turning(at: readonly number[], bearings: readonly number[], count: number): WatchSample[] {
  const unwound: number[] = []
  for (const bearing of bearings) {
    const last = unwound[unwound.length - 1] ?? bearing
    unwound.push(last + ((((bearing - last) % 360) + 540) % 360) - 180)
  }
  return between(at, unwound, count).map(([time, value]) => [time, ((value % 360) + 360) % 360])
}
/** Millimetres in each hour, from amounts that fell since the step before: spread evenly over the hours between. */
export function falling(at: readonly number[], amounts: readonly number[], count: number): WatchSample[] {
  let i = 0
  return hourly(count).map((time) => {
    while (i < at.length - 1 && at[i] < time) i++
    return [time, i && at[i] >= time ? amounts[i] / (at[i] - at[i - 1]) : 0]
  })
}

/** A station's record up to now with the forecast after it. */
export function withForecast(
  station: { id: string } & Weather,
  raw: RawForecast,
  now: number,
  hours: number,
): Weather & { forecast: Forecast } {
  const from = ({ run, leads }: RawRun) => leads.map((lead) => (Date.parse(run) - now) / HOUR + lead)
  const columns = (at: number[], values: Columns<number[]>): Weather => ({
    temp: between(at, values.temp, hours),
    humidity: between(at, values.humidity, hours),
    wind: between(at, values.wind, hours),
    windFrom: turning(at, values.windFrom, hours),
    rain: falling(at, values.rain, hours),
  })
  // What has already happened is known, so every run shares it.
  const past = Object.fromEntries(
    weatherKeys.map((key) => [key, station[key].filter(([time]) => time <= 0)]),
  ) as unknown as Weather
  const join = (ahead: Weather) =>
    Object.fromEntries(weatherKeys.map((key) => [key, [...past[key], ...ahead[key]]])) as unknown as Weather
  const own = raw.best.stations[station.id]
  const best = columns(from(raw.best), own)
  const spread = raw.runs.stations[station.id]
  const ahead = from(raw.runs)
  return {
    ...join(best),
    forecast: {
      model: raw.best.model,
      run: Date.parse(raw.best.run),
      out: Date.parse(raw.best.out),
      cell: raw.best.cell,
      point: own.point,
      km: own.km,
      ground: own.ground,
      height: own.height,
      gust: own.gust ? between(from(raw.best), own.gust, hours) : [],
      spread: { model: raw.runs.model, run: Date.parse(raw.runs.run), count: raw.runs.count },
      members: (spread?.rain ?? []).map((_, i) =>
        join({
          ...best,
          ...(spread.temp
            ? columns(
                ahead,
                Object.fromEntries(weatherKeys.map((key) => [key, spread[key]![i]])) as unknown as Columns<number[]>,
              )
            : { rain: falling(ahead, spread.rain[i], hours) }),
        }),
      ),
    },
  }
}
export const weatherKeys = ['temp', 'humidity', 'wind', 'windFrom', 'rain'] as const

const sum = (series: readonly WatchSample[]) => series.reduce((total, [, value]) => total + value, 0)
const most = (series: readonly WatchSample[]) => Math.max(...series.map(([, value]) => value))

/** How the forecast and the record compare over the hours after now that both have. */
export function compare(station: Station, hours = 48) {
  const inside = ([time]: WatchSample) => time > 0 && time <= hours
  const pair = (key: keyof Weather) => {
    const recorded = station.record[key].filter(inside)
    const at = new Set(recorded.map(([time]) => time))
    return { recorded, forecast: station[key].filter((sample) => at.has(sample[0])) }
  }
  const error = (key: 'temp' | 'humidity' | 'wind') => {
    const { recorded, forecast } = pair(key)
    return recorded.reduce((total, [, value], i) => total + forecast[i][1] - value, 0) / recorded.length
  }
  const [rain, wind] = [pair('rain'), pair('wind')]
  return {
    hours,
    /** Hours of the record that hold a rain reading. */
    rainHours: rain.recorded.length,
    rain: { forecast: sum(rain.forecast), recorded: sum(rain.recorded) },
    wind: { forecast: most(wind.forecast), recorded: most(wind.recorded) },
    /** Forecast less record, on average. */
    warmer: error('temp'),
    damper: error('humidity'),
    windier: error('wind'),
  }
}

const off = (value: number, [over, under]: [string, string], unit: string, digits = 0) =>
  Math.abs(value) < 0.5 * 10 ** -digits + 1e-9
    ? null
    : `${Math.abs(value).toFixed(digits)}${unit} ${value > 0 ? over : under}`
const list = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`

/** How far off the forecast was at a station over the next two days, in plain words. */
export function missWords(station: Station): string {
  const { rain, wind, rainHours, hours, warmer, damper, windier } = compare(station)
  const [due, fell] = [Math.round(rain.forecast), Math.round(rain.recorded)]
  const gaps = rainHours < hours ? ` in the ${rainHours} h that have a reading` : ''
  const wet =
    due === 0 && fell === 0
      ? `no rain was forecast${gaps} and none fell`
      : `${due ? `${due} mm of rain was forecast` : 'no rain was forecast'}${gaps} and ${fell ? `${fell} mm` : 'none'} fell`
  const mean = [
    off(warmer, ['too warm', 'too cold'], ' °C', 1),
    off(damper, ['points of humidity too damp', 'points of humidity too dry'], ''),
    off(windier, ['too windy', 'too calm'], ' km/h'),
  ].filter((words) => words !== null)
  return `At ${station.name}, over the ${hours} h after now, ${wet}. On average the forecast was ${mean.length ? list(mean) : 'right to the degree'}. The strongest hour of wind was forecast at ${Math.round(wind.forecast)} km/h; ${Math.round(wind.recorded)} was recorded.`
}

const utc = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
export const runTime = (time: number) => `${utc.format(new Date(time))} UTC`

const names: Record<string, string> = {
  GFS: 'NOAA GFS, the U.S. global weather model',
  'GEFS control': "the unvaried run of NOAA GEFS, the U.S. model's ensemble",
}
/** Which forecast stands after now, and how old it was. */
export function forecastWords({ forecast }: Station, now: number): string {
  const { model, run, out, spread } = forecast
  const age = (time: number) => `${Math.round((now - time) / HOUR)} h`
  return `After now: ${names[model] ?? model}, the run of ${runTime(run)}, ${age(run)} old. All of it was out ${age(out)} before now. The spread is ${spread.count} runs of ${spread.model}, NOAA's ensemble, from ${runTime(spread.run)}, ${age(spread.run)} old.`
}
/** What a model cell cannot see at this station. */
export function cellWords({ name, forecast }: Station): string {
  const { cell, km, ground, height } = forecast
  const above = ground - height
  return `The model sees the land in cells of ${cell}°, about ${Math.round(cell * 111)} km from north to south, so valleys are smoothed away. Its nearest point is ${Math.round(km)} km from ${name} and stands at ${ground} m, ${Math.abs(above)} m ${above > 0 ? 'above' : 'below'} the station. Nothing is corrected for that.`
}
