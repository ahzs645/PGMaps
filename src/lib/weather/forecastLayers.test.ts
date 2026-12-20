import { describe, expect, it } from 'vitest'

import {
  CHECKED_ON,
  FORECAST_LAYER_KEYS,
  FORECAST_LAYERS,
  FORECAST_MODELS,
  forecastLegendUrl,
  forecastRequestKey,
  forecastRequestTiles,
  forecastSource,
  forecastTileUrl,
  leadHours,
  modelFor,
  modelsFor,
  nearestValidTime,
  parseForecastTimes,
  runLabel,
} from './forecastLayers'

/**
 * Every GeoMet layer and style the catalogue names, as read from GeoMet's GetCapabilities (GeoMet-Weather,
 * https://geo.weather.gc.ca/geomet?service=WMS&version=1.3.0&request=GetCapabilities) on 19 December 2026, each with
 * the time dimension it listed then. A change to the catalogue changes this list on purpose, after checking the
 * new name against GeoMet again.
 */
const CHECKED: Record<string, { style: string; time: string; run: string }> = {
  'HRDPS.CONTINENTAL_TT': {
    style: 'TEMPERATURE-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  RDPS_10km_AirTemp_2m: {
    style: 'TEMPERATURE-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-23T06:00:00Z/PT1H',
    run: 'PT6H',
  },
  GDPS_15km_AirTemp_2m: {
    style: 'TEMPERATURE-LINEAR',
    time: '2026-12-19T12:00:00Z,… (1 h then 3 h, to 2026-12-29T12:00:00Z)',
    run: 'PT12H',
  },
  'HRDPS.CONTINENTAL_WSPD': {
    style: 'WINDSPEEDKMH-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  RDPS_10km_WindSpeed_10m: {
    style: 'WINDSPEEDKMH-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-23T06:00:00Z/PT1H',
    run: 'PT6H',
  },
  GDPS_15km_WindSpeed_10m: { style: 'WINDSPEEDKMH-LINEAR', time: 'comma list', run: 'PT12H' },
  'HRDPS.CONTINENTAL_UU': {
    style: 'WINDARROWKMH',
    time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  RDPS_10km_Winds_10m: { style: 'WINDARROWKMH', time: '2026-12-19T18:00:00Z/2026-12-23T06:00:00Z/PT1H', run: 'PT6H' },
  GDPS_15km_Winds_10m: { style: 'WINDARROWKMH', time: 'comma list', run: 'PT12H' },
  'HRDPS.CONTINENTAL_WGE': {
    style: 'GUST_MS2KMH-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  RDPS_10km_WindGust_10m: {
    style: 'GUST_MS2KMH-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-23T06:00:00Z/PT1H',
    run: 'PT6H',
  },
  GDPS_15km_WindGust_10m: { style: 'GUST_MS2KMH-LINEAR', time: 'comma list', run: 'PT12H' },
  'HRDPS-WEonG_2.5km_SnowLevelHeight': {
    style: 'SnowHeight_Dis',
    time: '2026-12-19T19:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  'RDPS-WEonG_10km_SnowLevelHeight': {
    style: 'SnowHeight_Dis',
    time: '2026-12-19T19:00:00Z/2026-12-23T06:00:00Z/PT1H',
    run: 'PT6H',
  },
  'GDPS-WEonG_15km_SnowLevelHeight': { style: 'SnowHeight_Dis', time: 'comma list', run: 'PT12H' },
  'HRDPS.CONTINENTAL_NT': { style: 'CLOUD', time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H', run: 'PT6H' },
  RDPS_10km_TotalCloudCover: { style: 'CLOUD', time: '2026-12-19T18:00:00Z/2026-12-23T06:00:00Z/PT1H', run: 'PT6H' },
  GDPS_15km_TotalCloudCover: { style: 'CLOUD', time: 'comma list', run: 'PT12H' },
  'HRDPS.CONTINENTAL.DIAG_PR_PT24H': {
    style: 'PRECIPMM-LINEAR',
    time: '2026-12-20T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  'RDPS_10km_Precip-Accum24h': {
    style: 'PRECIPMM-LINEAR',
    time: '2026-12-20T18:00:00Z/2026-12-23T06:00:00Z/PT6H',
    run: 'PT6H',
  },
  'GDPS_15km_Precip-Accum24h': { style: 'PRECIPMM-LINEAR', time: '2026-12-20T12:00:00Z,… (6 h)', run: 'PT12H' },
  'HRDPS.CONTINENTAL_PR': {
    style: 'PRECIPMM-LINEAR',
    time: '2026-12-19T19:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  'RDPS_10km_Precip-Accum': {
    style: 'PRECIPMM-LINEAR',
    time: '2026-12-19T19:00:00Z/2026-12-23T06:00:00Z/PT1H',
    run: 'PT6H',
  },
  'GDPS_15km_Precip-Accum': { style: 'PRECIPMM-LINEAR', time: 'comma list', run: 'PT12H' },
  'HRDPS.CONTINENTAL.DIAG_SN_PT24H': {
    style: 'Snow-Accum_0to100cm_BlueRed',
    time: '2026-12-20T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  'RDPS_10km_Snow-Accum24h': {
    style: 'Snow-Accum_0to100cm_BlueRed',
    time: '2026-12-20T18:00:00Z/2026-12-23T06:00:00Z/PT6H',
    run: 'PT6H',
  },
  'GDPS_15km_Snow-Accum24h': { style: 'Snow-Accum_0to100cm_BlueRed', time: 'comma list', run: 'PT12H' },
  'HRDPS.CONTINENTAL_SD': {
    style: 'SNOWDEPTH-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  RDPS_10km_SnowDepth: {
    style: 'SNOWDEPTH-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-23T06:00:00Z/PT1H',
    run: 'PT6H',
  },
  GDPS_15km_SnowDepth: { style: 'SNOWDEPTH-LINEAR', time: 'comma list', run: 'PT12H' },
  'RAQDPS.SFC_PM2.5': {
    style: 'PM2.5_0to100ugm3_Dis',
    time: '2026-12-19T12:00:00Z/2026-12-22T12:00:00Z/PT1H',
    run: 'PT12H',
  },
  'RDWPS_2.5km_SignificantWaveHeight': {
    style: 'MODELWAVEHEIGHT_OCEAN-LINEAR',
    time: '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H',
    run: 'PT6H',
  },
  GDWPS_25km_HTSGW_PT1H: {
    style: 'MODELWAVEHEIGHT_OCEAN-LINEAR',
    time: '2026-12-19T12:00:00Z/2026-12-23T00:00:00Z/PT1H',
    run: 'PT12H',
  },
  'CIOPS-West_2km_SeaWaterPotentialTemp_0.5m': {
    style: 'SeaWaterPotentialTemp_Dis',
    time: '2026-12-19T12:00:00Z/2026-12-21T12:00:00Z/PT1H',
    run: 'PT6H',
  },
  'OCEAN.GIOPS.2D_TM2': {
    style: 'SeaWaterPotentialTemp_Dis',
    time: '2026-12-19T15:00:00Z/2026-12-29T12:00:00Z/PT3H',
    run: 'PT12H',
  },
}

/** A capabilities document with one layer, as GeoMet answers a one-layer request. */
const capabilities = (name: string, time: string, run: string) => `<?xml version="1.0"?>
<WMS_Capabilities><Capability><Layer><Layer queryable="1"><Name>${name}</Name><Title>${name}</Title>
<Dimension name="time" units="ISO8601" default="2026-12-19T22:00:00Z" nearestValue="0">${time}</Dimension>
<Dimension name="reference_time" units="ISO8601" default="${run}" multipleValues="1" nearestValue="0">2026-12-18T06:00:00Z/${run}/PT6H</Dimension>
<Style><Name>TEMPERATURE-LINEAR</Name></Style></Layer></Layer></Capability></WMS_Capabilities>`

describe('the forecast catalogue', () => {
  it('names only the GeoMet layers and styles checked against its capabilities', () => {
    expect(CHECKED_ON).toBe('2026-12-19')
    const named = FORECAST_LAYER_KEYS.flatMap((key) =>
      Object.values(FORECAST_LAYERS[key].sources).map((source) => [source.layer, source.style]),
    )
    expect(Object.fromEntries(named)).toEqual(
      Object.fromEntries(Object.entries(CHECKED).map(([layer, { style }]) => [layer, style])),
    )
  })

  it('draws every field at 100% but snow, the snow level and PM2.5, at 80%', () => {
    const faint = FORECAST_LAYER_KEYS.filter((key) => FORECAST_LAYERS[key].opacity !== 1)
    expect(faint).toEqual(['snowLevel', 'snowfall24h', 'snowDepth', 'pm25'])
    expect(faint.every((key) => FORECAST_LAYERS[key].opacity === 0.8)).toBe(true)
  })

  it('offers each field the models that draw it, and falls back to the first', () => {
    expect(modelsFor('temperature')).toEqual(['HRDPS', 'RDPS', 'GDPS'])
    expect(modelsFor('pm25')).toEqual(['RAQDPS'])
    expect(modelsFor('seaTemperature')).toEqual(['CIOPS-West', 'GIOPS'])
    expect(modelFor('gusts', 'GDPS')).toBe('GDPS')
    expect(modelFor('pm25', 'HRDPS')).toBe('RAQDPS')
    expect(modelFor('waves', null)).toBe('RDWPS')
    expect(forecastSource('pm25', 'HRDPS')).toBeNull()
    for (const key of FORECAST_LAYER_KEYS)
      for (const model of modelsFor(key)) expect(FORECAST_MODELS[model].key).toBe(model)
  })

  it('builds GeoMet GetMap tiles and legends for MapLibre to fill', () => {
    const source = forecastSource('temperature', 'HRDPS')!
    const tiles = forecastTileUrl(source, '2026-12-20T06:00:00Z')
    expect(tiles).toContain('LAYERS=HRDPS.CONTINENTAL_TT')
    expect(tiles).toContain('STYLES=TEMPERATURE-LINEAR')
    expect(tiles).toContain('BBOX={bbox-epsg-3857}')
    expect(tiles).toContain('TIME=2026-12-20T06%3A00%3A00Z')
    expect(tiles).toContain('WIDTH=512')
    expect(forecastLegendUrl(source)).toContain('REQUEST=GetLegendGraphic')
    // Without a run, GeoMet draws its latest; nothing names one.
    expect(tiles).not.toContain('DIM_REFERENCE_TIME')
    const request = { layer: 'pm25', model: 'HRDPS', time: '2026-12-20T06:00:00Z', run: null } as const
    expect(forecastRequestTiles(request)).toBeNull()
    expect(forecastRequestKey(request)).toBe('pm25|HRDPS|2026-12-20T06:00:00Z|latest')
  })

  /*
   * Checked against GeoMet on 19 December 2026 with curl: a GetMap of HRDPS.CONTINENTAL_TT at TIME=2026-12-20T00Z
   * with DIM_REFERENCE_TIME=2026-12-19T18:00:00Z (the latest run) returned the same 512 px PNG as without it;
   * the 12Z run's returned a different PNG; and TIME=2026-12-19T13Z, outside the latest run, returned a NoMatch
   * exception without DIM_REFERENCE_TIME and an image with the 12Z run's.
   */
  it('pins the tiles to the run the times and the label came from, and keys the hand-off on it', () => {
    const at = { layer: 'temperature', model: 'HRDPS', time: '2026-12-20T00:00:00Z' } as const
    const run18 = { ...at, run: '2026-12-19T18:00:00Z' }
    const run00 = { ...at, run: '2026-12-20T00:00:00Z' }
    expect(forecastRequestTiles(run18)).toContain(
      '&TIME=2026-12-20T00%3A00%3A00Z&DIM_REFERENCE_TIME=2026-12-19T18%3A00%3A00Z',
    )
    expect(forecastRequestTiles(run00)).toContain('DIM_REFERENCE_TIME=2026-12-20T00%3A00%3A00Z')
    // A new run is a new request: the map hands over to its tiles, and no cache holds one run under another's URL.
    expect(forecastRequestKey(run18)).not.toBe(forecastRequestKey(run00))
    expect(forecastRequestTiles(run18)).not.toBe(forecastRequestTiles(run00))
  })
})

describe('valid times and runs', () => {
  it('reads a range of valid times and the latest run', () => {
    const read = parseForecastTimes(
      capabilities('HRDPS.CONTINENTAL_TT', '2026-12-19T18:00:00Z/2026-12-21T18:00:00Z/PT1H', '2026-12-19T18:00:00Z'),
      'HRDPS.CONTINENTAL_TT',
    )!
    expect(read.times).toHaveLength(49)
    expect(read.times[0]).toBe('2026-12-19T18:00:00Z')
    expect(read.times.at(-1)).toBe('2026-12-21T18:00:00Z')
    expect(read.run).toBe('2026-12-19T18:00:00Z')
  })

  it('reads a comma list whose step changes (GDPS 24 h precipitation, 6-hourly)', () => {
    const list = [
      '2026-12-20T12:00:00Z',
      '2026-12-20T18:00:00Z',
      '2026-12-21T00:00:00Z',
      '2026-12-29T06:00:00Z',
      '2026-12-29T12:00:00Z',
    ].join(',')
    const read = parseForecastTimes(
      capabilities('GDPS_15km_Precip-Accum24h', list, '2026-12-19T12:00:00Z'),
      'GDPS_15km_Precip-Accum24h',
    )!
    expect(read.times).toEqual([
      '2026-12-20T12:00:00Z',
      '2026-12-20T18:00:00Z',
      '2026-12-21T00:00:00Z',
      '2026-12-29T06:00:00Z',
      '2026-12-29T12:00:00Z',
    ])
    expect(leadHours(read.times[0], read.run)).toBe(24)
    expect(parseForecastTimes('<WMS_Capabilities/>', 'GDPS_15km_Precip-Accum24h')).toBeNull()
  })

  it('finds the nearest valid time, the earlier on a tie', () => {
    const times = ['2026-12-20T00:00:00Z', '2026-12-20T03:00:00Z', '2026-12-20T06:00:00Z']
    expect(nearestValidTime(times, '2026-12-20T04:10Z')).toBe('2026-12-20T03:00:00Z')
    expect(nearestValidTime(times, '2026-12-20T04:30Z')).toBe('2026-12-20T03:00:00Z')
    expect(nearestValidTime(times, Date.parse('2026-12-20T05:00:00Z'))).toBe('2026-12-20T06:00:00Z')
    expect(nearestValidTime(times, '2027-01-01T00:00Z')).toBe('2026-12-20T06:00:00Z')
    expect(nearestValidTime([], '2026-12-20T00:00:00Z')).toBeNull()
  })

  it('labels a time by its run and lead', () => {
    expect(runLabel('HRDPS', '2026-12-20T00:00:00Z', '2026-12-19T18:00:00Z')).toBe('HRDPS 18Z run, +6 h')
    expect(runLabel('GDPS', null, '2026-12-19T12:00:00Z')).toBe('GDPS 12Z run')
    expect(runLabel('RDPS', '2026-12-20T00:00:00Z', null)).toBe('RDPS')
  })
})
