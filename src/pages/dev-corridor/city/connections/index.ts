import type { FeatureCollection, Position } from 'geojson'
import { readQueryInPages } from '@/lib/arcgisQueryParts'
import { fromGeo, toGeo } from '../cityModel'
import type { CityData, XY } from '../sceneData'
import type { ConnectionKey } from './kinds'

const CITY = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services'
const HUB = 'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices'
const BC = 'https://maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_mineral_tenure/MapServer'

interface Source {
  id: string
  service: string
  where: string
  /** The installation date field, where the owner publishes one. */
  installed?: string
  colour: string
  /** Metres below the drawn ground: a drawing order, never a depth. A service sits level with its main. */
  level: number
  width: number
}

interface Connection {
  label: string
  description: string
  colour: string
  sources: Source[]
}

/** What the owners publish about the lines under the streets beyond the mains. Nothing here is in the build:
 * each is read from its service when its row is switched on. */
export const CONNECTIONS: Record<ConnectionKey, Connection> = {
  services: {
    label: 'Service lines',
    description: 'Active water, sanitary and storm lines from the mains to each lot, read from the City when shown.',
    colour: '#50d5ff',
    sources: [
      {
        id: 'water',
        service: `${CITY}/OpenData_WaterInfrastructure/FeatureServer/20`,
        where: 'lifecyclestatus = 8',
        installed: 'installdate',
        colour: '#50d5ff',
        level: 12,
        width: 0.55,
      },
      {
        id: 'sanitary',
        service: `${CITY}/OpenData_SanitaryInfrastructure/FeatureServer/18`,
        where: "LifeCycleStatus = 'ACT'",
        installed: 'InstallDate',
        colour: '#94f8ad',
        level: 36,
        width: 0.55,
      },
      {
        id: 'storm',
        service: `${CITY}/OpenData_StormInfrastructure/FeatureServer/17`,
        where: "LifeCycleStatus = 'ACT'",
        installed: 'InstallDate',
        colour: '#ffb665',
        level: 24,
        width: 0.55,
      },
    ],
  },
  districtEnergy: {
    label: 'District Energy',
    description: 'Hot-water supply and return pipes between downtown buildings, read from the City when shown.',
    colour: '#ff8f80',
    sources: [
      {
        id: 'heat',
        service: `${HUB}/District_Energy/MapServer/2`,
        where: '1=1',
        colour: '#ff8f80',
        level: 9,
        width: 1,
      },
    ],
  },
  gas: {
    label: 'Gas mains',
    description:
      'Active pipeline segments with a BC Energy Regulator permit, read from the Province when shown. Local gas lines are not published.',
    colour: '#f4e04d',
    sources: [
      {
        id: 'gas',
        service: `${BC}/28`,
        where: "STATUS = 'Active'",
        colour: '#f4e04d',
        level: 6,
        width: 1.2,
      },
    ],
  },
}

export interface ConnectionLine {
  path: XY[]
  year: number | null
}
/** One entry for each source of a row. */
export type ConnectionLines = { id: string; lines: ConnectionLine[] }[]
/** What has been read so far. */
export type Connections = Partial<Record<ConnectionKey, ConnectionLines>>

export function connectionQuery(source: Source, { bounds, origin }: Pick<CityData, 'bounds' | 'origin'>) {
  const [west, north, east, south] = bounds
  const [left, top] = toGeo([west, north], origin)
  const [right, bottom] = toGeo([east, south], origin)
  const url = new URL(source.service + '/query')
  url.search = new URLSearchParams({
    f: 'geojson',
    where: source.where,
    // Only what is drawn: no asset number, lot or account.
    outFields: source.installed ?? 'OBJECTID',
    geometry: [left, bottom, right, top].map((v) => v.toFixed(6)).join(),
    geometryType: 'esriGeometryEnvelope',
    spatialRel: 'esriSpatialRelIntersects',
    inSR: '4326',
    outSR: '4326',
    geometryPrecision: '6',
  }).toString()
  return url.toString()
}

/** The parts of a line inside the model, cut where it crosses the edge. */
export function insideFrame(path: XY[], [west, north, east, south]: CityData['bounds']): XY[][] {
  const parts: XY[][] = []
  let part: XY[] = []
  const end = () => {
    if (part.length > 1) parts.push(part)
    part = []
  }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    const dx = b[0] - a[0],
      dy = b[1] - a[1]
    // Liang–Barsky: the share of this segment within all four edges.
    let from = 0,
      to = 1
    for (const [step, room] of [
      [-dx, a[0] - west],
      [dx, east - a[0]],
      [-dy, a[1] - north],
      [dy, south - a[1]],
    ]) {
      if (step === 0) {
        if (room < 0) to = -1
      } else if (step < 0) from = Math.max(from, room / step)
      else to = Math.min(to, room / step)
    }
    if (from >= to) {
      end()
      continue
    }
    const at = (t: number): XY => [a[0] + dx * t, a[1] + dy * t]
    if (from > 0) end()
    if (!part.length) part.push(from > 0 ? at(from) : a)
    part.push(to < 1 ? at(to) : b)
    if (to < 1) end()
  }
  end()
  return parts
}

export function connectionLines(
  answer: FeatureCollection,
  { bounds, origin }: Pick<CityData, 'bounds' | 'origin'>,
  installed?: string,
): ConnectionLine[] {
  return answer.features.flatMap(({ geometry, properties }) => {
    if (geometry?.type !== 'LineString' && geometry?.type !== 'MultiLineString') return []
    const date = installed ? properties?.[installed] : null
    // The City stores an unknown date as nothing or as zero.
    const year = typeof date === 'number' && date !== 0 ? new Date(date).getUTCFullYear() : null
    const parts: Position[][] = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
    return parts
      .flatMap((part) =>
        insideFrame(
          part.map(([lon, lat]) => fromGeo([lon, lat], origin)),
          bounds,
        ),
      )
      .map((path) => ({ path, year }))
  })
}

/** Every source of a row, whole or an error: never part of a network. */
export function readConnections(
  key: ConnectionKey,
  frame: Pick<CityData, 'bounds' | 'origin'>,
  readJson: (url: string, signal: AbortSignal) => Promise<unknown>,
  signal: AbortSignal,
): Promise<ConnectionLines> {
  return Promise.all(
    CONNECTIONS[key].sources.map(async (source) => {
      const answer = await readQueryInPages(connectionQuery(source, frame), readJson, signal)
      return { id: source.id, lines: connectionLines(answer, frame, source.installed) }
    }),
  )
}
