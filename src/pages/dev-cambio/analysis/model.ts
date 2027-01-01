import {
  annualPeakFrequency,
  extractDrainage,
  drainageLines,
  delineateWatershed,
  steadyInundation,
  screenInfrastructure,
  type HydroGrid,
  type AnnualPeak,
  type InfrastructureAsset,
  type Drainage,
  type LocalPoint,
} from '@pgmaps/geo-toolkit/hydrology-analysis'

// Retain the regional notices with both the raster and derived vector exports.
export const terrainCredits = {
  source: 'Mapzen Terrain Tiles on AWS Open Data',
  url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  providers: [
    'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736.',
    'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017.',
    'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich.',
    'Canada terrain data contains information licensed under the Open Government Licence – Canada.',
    'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers.',
    'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration',
    'Mexico terrain data source: INEGI, Continental relief, 2016.',
    'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved).',
    'Norway terrain data © Kartverket.',
    'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved.',
    'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.',
  ],
}

export interface Study {
  name: string
  grid: HydroGrid
  thresholdM2: number
  periodYears?: number
  outlet?: number
  assets: InfrastructureAsset[]
  peaks?: AnnualPeak[]
  // Only a deliberately aligned project can drive the hydraulic solver.
  reach?: { channel: number | number[]; roughness: number; tailwaterM: number }
  origin?: { pixelX: number; pixelY: number; zoom: number }
}

export function teachingValley(): Study {
  const width = 121,
    height = 101,
    cellM = 5
  const elevationM = Array.from({ length: width * height }, (_, i) => {
    const x = (i % width) - 60,
      y = Math.floor(i / width)
    const d = Math.abs(x)
    const slope = (100 - y) * 0.005
    const floodplain = 1.65 + Math.max(0, d - 3) * 0.048
    const bank = Math.min(floodplain, Math.max(0, d - 1) * 0.825 + Math.min(1, d) * 0.07)
    const tributary = Math.cos((y + Math.abs(x) * 0.45 + (x > 0 ? 10 : 0)) * 0.19)
    return 100 + slope + bank + Math.max(0, d - 3) * 0.048 + Math.max(0, d - 17) ** 1.25 * (0.16 + 0.085 * tributary)
  })
  return {
    name: 'Willow Valley · synthetic',
    grid: { height, width, cellM, elevationM },
    thresholdM2: 6500,
    outlet: 94 * width + 60,
    assets: [
      {
        id: 'West road',
        path: [
          [24, 42],
          [193, 153],
          [307, 153],
          [513, 153],
        ],
      },
      {
        id: 'Riverside trail',
        path: [
          [345, 12],
          [338, 202],
          [365, 350],
          [379, 489],
        ],
      },
      {
        id: 'South crossing',
        path: [
          [108, 437],
          [486, 335],
        ],
      },
      { id: 'Pump house', path: [[328, 252]] },
      { id: 'Hill shelter', path: [[111, 318]] },
    ],
    peaks: [
      42, 54, 39, 48, 71, 85, 62, 23, 32, 74, 64, 38, 42, 46, 57, 37, 84, 98, 54, 42, 36, 69, 66, 42, 45, 37, 72, 89,
      62, 45, 51, 39,
    ].map((dischargeM3s, i) => ({ year: 1991 + i, dischargeM3s })),
    reach: { channel: 60, roughness: 0.038, tailwaterM: 102.45 },
  }
}

export function readPeaks(text: string) {
  const lines = text.trim().split(/\r?\n/)
  if (lines.shift()?.trim() !== 'year,dischargeM3s' || lines.length > 500)
    throw new Error('Expected a year,dischargeM3s header and at most 500 annual peaks.')
  const peaks = lines.map((row, i) => {
    const values = row.split(',').map((v) => v.trim())
    if (values.length !== 2 || values.some((v) => !v)) throw new Error('Check the peak on CSV line ' + (i + 2) + '.')
    return { year: Number(values[0]), dischargeM3s: Number(values[1]) }
  })
  annualPeakFrequency(peaks)
  return peaks
}

export function checkAssets(assets: InfrastructureAsset[]) {
  if (
    !Array.isArray(assets) ||
    assets.length > 500 ||
    assets.some(
      (a) =>
        typeof a?.id !== 'string' ||
        !a.id.trim() ||
        !Array.isArray(a.path) ||
        !a.path.length ||
        a.path.some(
          (p) => !Array.isArray(p) || p.length !== 2 || !p.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e8),
        ) ||
        (a.path.length > 1 && a.path.every((p) => p[0] === a.path[0][0] && p[1] === a.path[0][1])),
    ) ||
    new Set(assets.map((a) => a.id)).size !== assets.length ||
    assets.reduce((sum, a) => sum + a.path.length, 0) > 10000
  )
    throw new Error(
      'Provide up to 500 uniquely named point or line assets with at most 10,000 valid vertices in total.',
    )
  return assets
}

export function readStudy(text: string): Study {
  const { name, grid, assets = [], peaks, thresholdM2, reach, outlet, origin, periodYears } = JSON.parse(text) as Study
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    !Array.isArray(grid?.elevationM) ||
    grid.width > 320 ||
    grid.height > 320 ||
    !Number.isFinite(thresholdM2) ||
    thresholdM2 <= 0 ||
    grid.cellM < 0.01 ||
    grid.cellM > 10000
  )
    throw new Error('Check the project, area threshold and elevation grid (maximum 320 × 320).')
  const ground = {
    width: grid.width,
    height: grid.height,
    cellM: grid.cellM,
    elevationM: grid.elevationM.map((z) => (z === null ? NaN : z)),
  }
  const flow = extractDrainage(ground, thresholdM2)
  if (outlet !== undefined) delineateWatershed(flow, outlet)
  if (peaks !== undefined) {
    if (!Array.isArray(peaks) || peaks.length > 500) throw new Error('Check annual peaks.')
    annualPeakFrequency(peaks)
  }
  if (
    origin !== undefined &&
    (!origin ||
      origin.zoom !== 12 ||
      !Number.isInteger(origin.pixelX) ||
      !Number.isInteger(origin.pixelY) ||
      origin.pixelX < 0 ||
      origin.pixelY < 0 ||
      origin.pixelX + grid.width > 256 * 2 ** 12 ||
      origin.pixelY + grid.height > 256 * 2 ** 12)
  )
    throw new Error('Invalid terrain origin.')
  if (reach !== undefined) {
    if (origin) throw new Error('Online terrain is restricted to drainage and crossing analysis.')
    if (
      !reach ||
      !peaks ||
      !Number.isFinite(reach.roughness) ||
      reach.roughness <= 0 ||
      !Number.isFinite(reach.tailwaterM) ||
      !(
        Number.isInteger(reach.channel) ||
        (Array.isArray(reach.channel) && reach.channel.length === grid.height && reach.channel.every(Number.isInteger))
      )
    )
      throw new Error('Provide site peaks, channel position, positive roughness and tailwater elevation for a reach.')
  }
  return {
    name,
    periodYears: periodYears && periods.includes(periodYears) ? periodYears : 10,
    grid: ground,
    thresholdM2,
    outlet,
    assets: checkAssets(assets),
    peaks,
    reach,
    origin,
  }
}

export function drainage(study: Study, thresholdM2: number) {
  const flow = extractDrainage(study.grid, thresholdM2)
  const largest = flow.sequence.reduce((a, b) => (flow.areaM2[a] > flow.areaM2[b] ? a : b))
  return { flow, lines: drainageLines(flow), largest }
}
export function snap(flow: Drainage, target: number) {
  const {
    grid: { width },
    order,
    areaM2,
  } = flow
  let result = target,
    best = Infinity
  for (const i of flow.sequence) {
    if (!order[i]) continue
    const dist = ((target % width) - (i % width)) ** 2 + (Math.floor(target / width) - Math.floor(i / width)) ** 2
    if (dist <= 16 && (dist < best || (dist === best && areaM2[i] > areaM2[result]))) {
      result = i
      best = dist
    }
  }
  return result
}

export const periods = [2, 5, 10, 25, 50, 100, 200]
export function simulate(study: Study, dischargeM3s: number | undefined, roughness: number, tailwaterM: number) {
  if (!study.reach || !dischargeM3s)
    return { error: 'Hydraulics needs an aligned reach and site-specific annual peaks.' }
  try {
    return {
      result: steadyInundation({ grid: study.grid, channel: study.reach.channel, dischargeM3s, roughness, tailwaterM }),
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Check sections and flow.' }
  }
}

export function resultsFile(input: {
  study: Study
  flow: Drainage
  outlet: number
  thresholdM2: number
  period: number
  roughness: number
  tailwaterM: number
  flood: ReturnType<typeof simulate>
  exposure: ReturnType<typeof screenInfrastructure>
}) {
  const { study, flow, outlet, thresholdM2, period, roughness, tailwaterM, flood, exposure } = input
  const basin = delineateWatershed(flow, outlet)
  const grid = { ...study.grid, elevationM: Array.from(study.grid.elevationM) }
  return JSON.stringify({
    ...study,
    periodYears: period,
    terrainCredits: study.origin ? terrainCredits : undefined,
    grid,
    outlet,
    thresholdM2,
    reach: study.reach ? { ...study.reach, roughness, tailwaterM } : undefined,
    notice:
      'Screening only. Cell centre depths include the channel. Terrain exposure does not establish structure failure or safety.',
    analysis: {
      periodYears: study.reach ? period : undefined,
      frequency: study.peaks ? annualPeakFrequency(study.peaks, periods) : undefined,
      downstreamIndex: Array.from(flow.next),
      areaM2: Array.from(flow.areaM2),
      filledM: Array.from(flow.filledM),
      order: Array.from(flow.order),
      streams: drainageLines(flow),
      watershed: { ...basin, mask: Array.from(basin.mask) },
      exposure,
      hydraulic: flood.result
        ? { ...flood.result, depthM: Array.from(flood.result.depthM) }
        : { unavailable: flood.error },
    },
  })
}

/** One GeoJSON asset per feature. Conversion is supplied by the georeferenced host. */
export function assetLines(text: string, project: (x: number, y: number) => LocalPoint) {
  const json = JSON.parse(text) as GeoJSON.FeatureCollection
  if (json?.type !== 'FeatureCollection' || !Array.isArray(json.features) || !json.features.length)
    throw new Error('Choose an asset FeatureCollection.')
  return checkAssets(
    json.features.map((f, i) => {
      const g = f.geometry
      if (g?.type !== 'Point' && g?.type !== 'LineString')
        throw new Error('Asset features must be Points or LineStrings.')
      const points = g.type === 'Point' ? [g.coordinates] : g.coordinates
      if (g.type === 'LineString' && points.length < 2) throw new Error('Asset lines need at least two coordinates.')
      return {
        id: String(f.properties?.id ?? f.id ?? f.properties?.name ?? i + 1),
        path: points.map(([x, y]) => {
          if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 85)
            throw new Error('GeoJSON assets need longitude and latitude.')
          return project(x, y)
        }),
      }
    }),
  )
}
