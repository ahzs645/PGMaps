import { describe, expect, it } from 'vitest'
import { readCityForecasts } from './cityForecasts'
import { ECCC_RADAR_SITES, nearestSite, scanTime, siteImageUrl } from './ecccSites'
import { keyAtOrBefore, level3ListUrl, mosaicTileTemplate, readBucketKeys } from './nexrad'
import { compassPoint, observationHour, observationsUrl, readObservations } from './observations'

describe('NEXRAD Level 3 bucket', () => {
  it('lists a site’s lowest tilt for a day, by the bucket’s three-letter id', () => {
    const url = level3ListUrl('KATX', 'velocity', new Date('2026-12-14T18:00:00Z'))
    expect(url).toContain('prefix=ATX_N0G_2026_12_14')
    expect(level3ListUrl('PACG', 'hydrometeor', new Date('2026-12-14T00:00:00Z'))).toContain('prefix=ACG_N0H_')
  })

  it('reads keys and picks the scan at or before a time', () => {
    const xml =
      '<ListBucketResult><Contents><Key>ATX_N0B_2026_12_14_18_43_02</Key></Contents>' +
      '<Contents><Key>ATX_N0B_2026_12_14_18_49_21</Key></Contents></ListBucketResult>'
    const keys = readBucketKeys(xml)
    expect(keys).toEqual(['ATX_N0B_2026_12_14_18_43_02', 'ATX_N0B_2026_12_14_18_49_21'])
    expect(keyAtOrBefore(keys, null)?.time).toBe('2026-12-14T18:49:21Z')
    expect(keyAtOrBefore(keys, '2026-12-14T18:48:00Z')?.key).toBe('ATX_N0B_2026_12_14_18_43_02')
    expect(keyAtOrBefore(keys, '2026-12-14T18:00:00Z')).toBeNull()
  })

  it('asks for both NOAA mosaics in one tile', () => {
    const url = mosaicTileTemplate('2026-12-14T18:48:14Z')
    expect(url).toContain('LAYERS=conus%3Aconus_bref_qcd%2Calaska%3Aalaska_bref_qcd')
    expect(url).toContain('BBOX={bbox-epsg-3857}')
    expect(url).toMatch(/TIME=2026-12-14T18%3A48%3A14Z$/)
  })
})

describe('ECCC site images', () => {
  it('names a scan’s images in its day’s folder, rounded down to the 6-minute scan', () => {
    expect(scanTime('2026-12-14T18:53:10Z').toISOString()).toBe('2026-12-14T18:48:00.000Z')
    expect(siteImageUrl('CASPG', 'dpqpeSnow', '2026-12-14T18:53:00Z')).toBe(
      'https://dd.weather.gc.ca/20261214/WXO-DD/radar/DPQPE/GIF/CASPG/20261214T1848Z_MSC_Radar-DPQPE_CASPG_Snow.gif',
    )
    expect(siteImageUrl('CASPG', 'cappiRain', '2026-12-14T00:02:00Z', true)).toBe(
      'https://dd.weather.gc.ca/20261214/WXO-DD/radar/CAPPI/GIF/CASPG/202612140000_CASPG_CAPPI_1.5_RAIN_A11Y.gif',
    )
  })

  it('finds the site nearest a place', () => {
    expect(nearestSite(ECCC_RADAR_SITES, 53.91, -122.78)?.id).toBe('CASPG')
    expect(nearestSite(ECCC_RADAR_SITES, 49.28, -123.12)?.id).toBe('CASAG')
  })
})

describe('observations', () => {
  it('reads the last whole hour once most stations have sent it', () => {
    expect(observationHour(Date.parse('2026-12-14T19:05:00Z'))).toBe('2026-12-14T18:00:00Z')
    expect(observationHour(Date.parse('2026-12-14T19:25:00Z'))).toBe('2026-12-14T19:00:00Z')
    expect(observationsUrl([-140, 48, -114, 60], '2026-12-14T18:00:00Z')).toContain('properties=stn_nam-value,')
  })

  it('merges a station’s records and skips records without a name or position', () => {
    const feature = (properties: Record<string, unknown>, coordinates = [-122.678, 53.884, 691]) => ({
      geometry: { coordinates },
      properties: { 'stn_nam-value': 'Prince George', 'date_tm-value': '2026-12-14T18:00:00.000Z', ...properties },
    })
    const stations = readObservations({
      features: [
        feature({ air_temp: 1.7, rel_hum: 81 }),
        feature({ mslp: 1006.8, air_temp: 1.8 }),
        feature({ air_temp: 5 }, [Number.NaN, 0]),
        { geometry: { coordinates: [0, 0] }, properties: { air_temp: 2 } },
      ],
    })
    expect(stations).toHaveLength(1)
    expect(stations[0].values).toEqual({ temperature: 1.8, humidity: 81, pressure: 1006.8 })
    expect(compassPoint(187)).toBe('S')
    expect(compassPoint(-10)).toBe('N')
    expect(compassPoint(350)).toBe('N')
  })
})

describe('city forecasts', () => {
  it('reads a place’s conditions, periods and warnings still in force', () => {
    const [city] = readCityForecasts(
      {
        features: [
          {
            geometry: { coordinates: [-122.78, 53.91] },
            properties: {
              identifier: 'bc-79',
              name: { en: 'Prince George', fr: 'Prince George' },
              currentConditions: {
                condition: { en: 'Cloudy' },
                temperature: { value: { en: 1.7 } },
                wind: { speed: { value: { en: 33 } }, direction: { value: { en: 'S' } } },
              },
              forecastGroup: {
                forecasts: [
                  {
                    period: { textForecastName: { en: 'Today' } },
                    textSummary: { en: 'Cloudy. High plus 3.' },
                    abbreviatedForecast: { textSummary: { en: 'Cloudy' } },
                  },
                ],
              },
              warnings: [
                { description: { en: 'YELLOW WARNING - WIND' }, expiryTime: { en: '2026-12-15T00:00:00Z' } },
                { description: { en: 'SPECIAL WEATHER STATEMENT' }, expiryTime: { en: '2026-12-10T03:44:26Z' } },
              ],
            },
          },
        ],
      },
      Date.parse('2026-12-14T19:00:00Z'),
    )
    expect(city.id).toBe('bc-79')
    expect(city.current?.temperature).toBe(1.7)
    expect(city.current?.windDirection).toBe('S')
    expect(city.current?.humidity).toBeNull()
    expect(city.periods).toEqual([{ name: 'Today', summary: 'Cloudy. High plus 3.', brief: 'Cloudy' }])
    expect(city.warnings).toEqual(['YELLOW WARNING - WIND'])
  })
})
