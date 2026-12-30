import { HMS_DENSITY_COLORS, SMOKE_LAYERS } from '@/maps/aqmap/lib/smokeLayers'
import { dateLabel, HOUR } from '../time'

// Each saved choice identifies an observation interval, independent of file order.
export const VISIBLE_WINDOWS = [
  { source: 'visible-0', start: '12:00', end: '15:00', satellite: 'GOES-WEST' },
  { source: 'visible-1', start: '15:00', end: '17:00', satellite: 'GOES-EAST' },
  { source: 'visible-2', start: '17:00', end: '20:00', satellite: 'GOES-EAST' },
  { source: 'visible-3', start: '20:00', end: '23:30', satellite: 'GOES-EAST' },
] as const

export type SmokeSource = 'modelled' | 'native' | (typeof VISIBLE_WINDOWS)[number]['source']

export function isSmokeSource(value: unknown): value is SmokeSource {
  return value === 'modelled' || value === 'native' || VISIBLE_WINDOWS.some((entry) => entry.source === value)
}

type Shape = GeoJSON.MultiPolygon | GeoJSON.Polygon
type Collection<T extends Shape = Shape> = GeoJSON.FeatureCollection<T, Record<string, unknown>>
export type SmokeArchive = {
  data: Collection
  bounds: [number, number, number, number]
  message: string
  bands: { color: string; label: number | string }[]
}

// RAQDPS metadata uses rotated grid coordinates. Fit the geographic rings
// instead and retain every interior ring, including areas masked by the model.
function boundsFor(data: Collection, geometry: Shape['type']): SmokeArchive['bounds'] {
  const invalid = new Error('Invalid smoke archive geometry.')
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length) throw invalid
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  for (const feature of data.features) {
    const shape = feature?.geometry
    if (feature?.type !== 'Feature' || shape?.type !== geometry || !shape.coordinates?.length) throw invalid
    for (const polygon of shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates) {
      if (!polygon.length) throw invalid
      for (const ring of polygon) {
        const last = ring[ring.length - 1]
        if (ring.length < 4 || last[0] !== ring[0][0] || last[1] !== ring[0][1]) throw invalid
        for (const [x, y] of ring) {
          if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 85.051129) throw invalid
          west = Math.min(west, x)
          east = Math.max(east, x)
          south = Math.min(south, y)
          north = Math.max(north, y)
        }
      }
    }
  }
  if (east <= west || north <= south) throw invalid
  return [west, south, east, north]
}

function forecastMessage(run: number, valid: number) {
  const sameDay = dateLabel(run, 'utc', 'date') === dateLabel(valid, 'utc', 'date')
  const runLabel = sameDay ? dateLabel(run, 'utc', 'hour') + ' UTC' : dateLabel(run, 'utc')
  return 'Valid ' + dateLabel(valid, 'utc') + ' · Run ' + runLabel
}

// Share AQMap's thresholds and colours only. Never substitute sample geometry.
export const contours = SMOKE_LAYERS.find((layer) => layer.key === 'modelledSmoke')!.legend.map((band) => ({
  color: band.color,
  label: parseInt(band.label, 10),
}))

export function parseModelledSmoke(data: Collection<GeoJSON.MultiPolygon>) {
  const invalid = new Error('Invalid ECCC smoke archive.')
  if (data?.features?.length !== contours.length) throw invalid
  const bounds = boundsFor(data, 'MultiPolygon')
  const first = data.features[0]?.properties
  const run = Date.parse(String(first?.modelTime))
  const valid = Date.parse(String(first?.forecastTime))
  if (
    !Number.isFinite(run) ||
    !Number.isFinite(valid) ||
    run > valid ||
    first.modelTime !== new Date(run).toISOString() ||
    first.forecastTime !== new Date(valid).toISOString()
  )
    throw invalid

  for (const [index, feature] of data.features.entries()) {
    const props = feature.properties
    const band = contours[index]
    if (
      props?.modelTime !== first.modelTime ||
      props.forecastTime !== first.forecastTime ||
      props.HeightUnit !== 'MAGL' ||
      props.altitude !== 1 ||
      props.minPm25 !== band.label ||
      String(props.fill).toLowerCase() !== band.color.toLowerCase()
    )
      throw invalid
  }
  return { data, run, valid, bounds, bands: contours, message: forecastMessage(run, valid) }
}

type NativeData = Collection<GeoJSON.Polygon> & {
  properties: {
    source: string
    driver: string
    scale: number
    minVisible: number
    classCounts: number[]
    grib: { unit: string; refTime: string; validTime: string; forecastSeconds: string }
  }
}

// ECCC PM2.5_0to100ugm3_Dis. The first nominal class starts at zero,
// but the synced vector product masks concentrations below 1 µg/m³.
const nativeBands = [
  '#21c5f4',
  '#1899c9',
  '#0d6796',
  '#fefc37',
  '#fecb2e',
  '#fd993f',
  '#fc6769',
  '#fe3b3b',
  '#fe0101',
  '#ca0713',
  '#650205',
].map((color, i) => ({ color, label: i === 10 ? '100+' : Math.max(1, i * 10) }))

export function parseNativePm25(data: NativeData) {
  const invalid = new Error('Invalid RAQDPS PM2.5 archive.')
  const meta = data?.properties
  const grib = meta?.grib
  if (
    meta?.driver !== 'GRIB' ||
    meta.scale !== 1e9 ||
    meta.minVisible !== 1 ||
    grib?.unit !== '[kg/(m^3)]' ||
    !/^\d{10}$/.test(grib.refTime) ||
    !/^\d{10}$/.test(grib.validTime) ||
    !/^\d{1,6}$/.test(grib.forecastSeconds)
  )
    throw invalid
  const run = Number(grib.refTime) * 1000
  const valid = Number(grib.validTime) * 1000
  const lead = (Number(grib.forecastSeconds) * 1000) / HOUR
  const cycle = new Date(run).toISOString().slice(0, 13).replace(/-/g, '')
  const filename = cycle + 'Z_MSC_RAQDPS_PM2.5_Sfc_RLatLon0.09_PT' + String(lead).padStart(3, '0') + 'H.grib2'
  if (
    run % HOUR ||
    !Number.isInteger(lead) ||
    lead > 72 ||
    valid !== run + lead * HOUR ||
    !meta.source?.startsWith('https://dd.weather.gc.ca/') ||
    !meta.source.endsWith('/' + filename)
  )
    throw invalid
  const bounds = boundsFor(data, 'Polygon')
  const seen = new Set<number>()
  for (const { properties: props } of data.features) {
    const c = props?.c
    if (
      typeof c !== 'number' ||
      !Number.isInteger(c) ||
      !nativeBands[c] ||
      props.pm25_min !== c * 10 ||
      props.pm25_max !== (c === 10 ? null : c * 10 + 10) ||
      props.label !== (c === 10 ? '100+' : c * 10 + '-' + (c * 10 + 10)) ||
      String(props.fill).toLowerCase() !== nativeBands[c].color
    )
      throw invalid
    seen.add(c)
  }
  if (
    !Array.isArray(meta.classCounts) ||
    meta.classCounts.length !== nativeBands.length ||
    meta.classCounts.some((n, c) => !Number.isInteger(n) || n < 0 || n > 0 !== seen.has(c))
  )
    throw invalid
  return { data, run, valid, bounds, bands: nativeBands, message: forecastMessage(run, valid) }
}

const densityBands = ['Light', 'Medium', 'Heavy'].map((label) => ({ color: HMS_DENSITY_COLORS[label], label }))

export function parseVisibleSmoke(data: Collection<GeoJSON.Polygon>) {
  const invalid = new Error('Invalid NOAA HMS smoke archive.')
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw invalid
  const groups = VISIBLE_WINDOWS.map((): Collection<GeoJSON.Polygon> => ({ type: 'FeatureCollection', features: [] }))
  for (const feature of data.features) {
    const props = feature?.properties
    const index = VISIBLE_WINDOWS.findIndex(
      ({ start, end, satellite }) =>
        props?.start === '2026-06-17T' + start + ':00.000Z' &&
        props.end === '2026-06-17T' + end + ':00.000Z' &&
        props.satellite === satellite,
    )
    if (
      index < 0 ||
      props.period !== props.start + '/' + props.end ||
      props.Satellite !== props.satellite ||
      props.Density !== props.density ||
      props.Start !== '2026168 ' + VISIBLE_WINDOWS[index].start.replace(':', '') ||
      props.End !== '2026168 ' + VISIBLE_WINDOWS[index].end.replace(':', '') ||
      !densityBands.some(({ label, color }) => label === props.density && color === props.fill)
    )
      throw invalid
    groups[index].features.push(feature)
  }
  return groups.map((group, i) => {
    const { start, end, satellite } = VISIBLE_WINDOWS[i]
    return {
      data: group,
      bounds: boundsFor(group, 'Polygon'),
      bands: densityBands,
      message: `Observed 17 Jun 2026, ${start}–${end} UTC · ${satellite}`,
    }
  })
}
