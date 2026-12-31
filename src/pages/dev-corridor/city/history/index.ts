import { distinct, list, strictObject } from '@/lib/jsonGuards'
import type { CityBuilding, CityData } from '../sceneData'

/** The municipal download date comes from ODB_v3_data_providers.csv, Building Outlines. */
export const ARCHIVE_SOURCE = {
  edition: 'ODB v3',
  label: 'April 2025 edition',
  title: 'Statistics Canada · Open Database of Buildings v3',
  published: '2025-04-15',
  downloaded: '2024-12-04',
  outlines: 12106,
  heights: 11913,
  url: 'https://www150.statcan.gc.ca/n1/pub/34-26-0001/342600012018001-eng.htm',
  metadata: 'https://www150.statcan.gc.ca/n1/pub/34-26-0001/2018001/metadata-eng.htm#a3',
  licence: 'https://open.canada.ca/en/open-government-licence-canada',
  credit:
    'Contains information licensed under the Open Government Licence – Canada. Contains information licensed under the Open Government License - City of Prince George.',
  note: 'Statistics Canada downloaded City outlines on 4 December 2024. Survey dates are unknown. Coverage and mapping methods vary between editions.',
} as const

export type ArchiveFrame = Pick<CityData, 'origin' | 'bounds'>
export interface BuildingArchive extends ArchiveFrame {
  edition: string
  published: string
  downloaded: string
  buildings: CityBuilding[]
}

/** Reject a mismatched edition or extent before replacing any building indices. */
export function checkArchive(value: unknown, frame: ArchiveFrame): BuildingArchive {
  const sheet = strictObject(value, 'Building archive', [
    'edition',
    'published',
    'downloaded',
    'origin',
    'bounds',
    'buildings',
  ])
  const matches = (raw: unknown, expected: number[]) =>
    list(raw, 'Archive frame', expected.length, expected.length).every((n, i) => n === expected[i])
  const { edition, published, downloaded } = ARCHIVE_SOURCE
  if (
    sheet.edition !== edition ||
    sheet.published !== published ||
    sheet.downloaded !== downloaded ||
    !matches(sheet.origin, frame.origin) ||
    !matches(sheet.bounds, frame.bounds)
  ) {
    throw Error('The building archive and city frame do not match. Please reload the scene.')
  }
  const rows = list(sheet.buildings, 'Archived buildings', 20000, 1)
  const [west, north, east, south] = frame.bounds
  const inside = (p: unknown) =>
    Array.isArray(p) &&
    p.length === 2 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    p[0] >= west &&
    p[0] <= east &&
    p[1] >= north &&
    p[1] <= south
  const valid = (b: unknown): b is CityBuilding => {
    const r = strictObject(b, 'Archive outline', [
      'id',
      'name',
      'kind',
      'at',
      'area',
      'rings',
      'year',
      'ground',
      'zone',
      'height',
    ])
    return (
      Number.isSafeInteger(r.id) &&
      r.kind === 'Archived building' &&
      r.name === '' &&
      r.ground === null &&
      r.zone === '' &&
      r.year === null &&
      inside(r.at) &&
      typeof r.area === 'number' &&
      Number.isFinite(r.area) &&
      r.area > 0 &&
      (r.height === null || (typeof r.height === 'number' && Number.isFinite(r.height) && r.height > 0)) &&
      list(r.rings, 'Archive polygon', 100, 1).every(
        (ring) =>
          Array.isArray(ring) &&
          ring.length >= 4 &&
          ring.every(inside) &&
          ring[0][0] === ring[ring.length - 1][0] &&
          ring[0][1] === ring[ring.length - 1][1],
      )
    )
  }
  if (!rows.every(valid)) throw Error('The archive has an invalid building outline or height.')
  distinct(
    rows.map((b) => b.id),
    'The archive repeats a building ID.',
  )
  if (
    rows.length !== ARCHIVE_SOURCE.outlines ||
    rows.filter((b) => b.height !== null).length !== ARCHIVE_SOURCE.heights
  )
    throw Error('The building archive is incomplete.')
  return { edition, published, downloaded, origin: frame.origin, bounds: frame.bounds, buildings: rows }
}
