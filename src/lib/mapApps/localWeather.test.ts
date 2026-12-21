import { describe, expect, it } from 'vitest'
import { createForecastReader, readForecast, forecastUrl, weatherLocation, weatherLines } from './localWeather'
describe('Local weather for a map point', () => {
  it('uses the name when known and the forecast coordinates otherwise', () => {
    expect(weatherLocation({ at: [-122.831, 53.891], location: 'Prince George' })).toBe('Prince George')
    expect(weatherLocation({ at: [-122.831, 53.891] })).toBe('53.89°N  122.83°W')
  })
  it('reuses a successful read briefly for the same point and never caches failures', async () => {
    const load = createForecastReader()
    const url = forecastUrl([-122.83, 53.89])
    let reads = 0
    const fetch = async () => {
      reads++
      return { current: { temperature_2m: 3, time: '2026-12-14T16:15' }, daily: { time: ['2026-12-14'] } }
    }
    await expect(load(url, 1, async () => ({}))).rejects.toThrow()
    const first = await load(url, 2, fetch)
    expect(await load(forecastUrl([-122.831, 53.891]), 1000, fetch)).toBe(first)
    expect(reads).toBe(1)
    await load(forecastUrl([-122.83, 53.91]), 1001, fetch)
    await load(url, 300002, fetch)
    expect(reads).toBe(3)
  })
  it('uses the trail point rounded to hundredths of a degree with the provider’s local dates', () => {
    const url = forecastUrl([-122.83092, 53.891])
    expect(url).toContain('https://api.open-meteo.com/v1/forecast?latitude=53.89&longitude=-122.83&')
    expect(url).toContain('weather_code,is_day')
    expect(url).toContain('timezone=auto&forecast_days=4')
    expect(() => forecastUrl([12, NaN])).toThrow()
  })
  it('chooses a symbol for current conditions and each forecast day, including night and unknown codes', () => {
    const get = (code: number, day: number) =>
      readForecast({
        current: { temperature_2m: 7, time: '2026-12-14T19:00', weather_code: code, is_day: day },
        daily: { time: ['2026-12-14'], weather_code: [code] },
      })
    expect(get(0, 0).icon).toBe('moon')
    expect(get(2, 0).icon).toBe('nightCloud')
    expect(get(2, 0).days[0].icon).toBe('partly')
    for (const [code, icon] of [
      [0, 'sun'],
      [3, 'cloud'],
      [48, 'fog'],
      [51, 'drizzle'],
      [61, 'rain'],
      [67, 'sleet'],
      [73, 'snow'],
      [95, 'storm'],
      [123, 'unknown'],
    ] as const)
      expect(get(code, 1).icon).toBe(icon)
  })
  it('keeps real zeroes, handles missing data, and uses local sunset and calendar dates', () => {
    const info = weatherLines(
      readForecast({
        current: {
          temperature_2m: 0,
          weather_code: 3,
          relative_humidity_2m: 91,
          time: '2026-12-14T00:15',
          apparent_temperature: -5.95,
        },
        daily: {
          time: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'],
          sunset: ['2026-12-14T16:49'],
          weather_code: [3, 71, 0, 1],
          precipitation_sum: [null, 0, null, 0.6],
          temperature_2m_max: [1, -2],
          temperature_2m_min: [-1, -9],
        },
      }),
    )
    expect(info).toMatchObject({ temperature: '0°C', condition: 'Overcast', icon: 'cloud', feels: 'Feels -6°' })
    expect(info.time).toContain('12:15 am local time')
    expect(info).toMatchObject({ other: 'Feels -6°', lead: 'air' })
    expect(info).toMatchObject({ humidity: 'Humidity 91%', high: '1°', low: '-1°' })
    expect(info.sunset).toBe('Sunset 4:49 pm')
    expect(info.days).toHaveLength(3)
    expect(info.days[0]).toMatchObject({ condition: 'Light snow', day: 'Tue', high: '-2°', low: '-9°', precip: '0 mm' })
    expect(info.days[1].precip).toBe('—')
    expect(() => readForecast({ current: {}, daily: {} })).toThrow(/Forecast unavailable/)
  })
  it('leads with the feels-like temperature when the reader asks, and the air temperature beside it', () => {
    const forecast = readForecast({
      current: { temperature_2m: 2.4, apparent_temperature: -3.6, weather_code: 0, time: '2026-12-14T09:00' },
      daily: { time: ['2026-12-14'] },
    })
    expect(weatherLines(forecast, 'feels-like')).toMatchObject({
      temperature: '-4°C',
      other: 'Air 2°C',
      lead: 'feels-like',
    })
    const noApparent = readForecast({
      current: { temperature_2m: 2.4, weather_code: 0, time: '2026-12-14T09:00' },
      daily: { time: ['2026-12-14'] },
    })
    expect(weatherLines(noApparent, 'feels-like')).toMatchObject({ temperature: '2°C', lead: 'air' })
  })
})
