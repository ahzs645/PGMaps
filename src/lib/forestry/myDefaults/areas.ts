/**
 * The areas a planner can choose from, and the box round one. Names come from the same DataBC layers
 * a block's own area is read from (`forestry-plan/auto/read.ts`), so the two always match.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import { quote, wfsPages, type Fetch } from '../wfsReads'
import type { HomeArea } from './defaults'

export type Bounds = [west: number, south: number, east: number, north: number]

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** Every timber supply area and BCTS operating area with a name, once each, in name order. */
export async function readAreas(fetch: Fetch, signal?: AbortSignal): Promise<HomeArea[]> {
  const [tsas, operating] = await Promise.all([
    wfsPages({
      fetch,
      signal,
      layer: 'pub:WHSE_ADMIN_BOUNDARIES.FADM_TSA_SV',
      filter: 'TSA_NUMBER_DESCRIPTION IS NOT NULL',
      propertyName: 'TSA_NUMBER_DESCRIPTION,OBJECTID',
      sortBy: 'OBJECTID',
      cap: 5000,
    }),
    wfsPages({
      fetch,
      signal,
      layer: 'pub:WHSE_FOREST_TENURE.BCTS_OPERATING_AREAS_SP',
      filter: 'OPERATING_AREA_NAME IS NOT NULL',
      propertyName: 'OPERATING_AREA_NAME,TIMBER_SALES_OFFICE_NAME,OBJECTID',
      sortBy: 'OBJECTID',
      cap: 5000,
    }),
  ])
  const areas = new Map<string, HomeArea>()
  for (const { properties: p } of tsas) {
    const name = text(p.TSA_NUMBER_DESCRIPTION)
    if (name) areas.set('tsa:' + name, { kind: 'tsa', name })
  }
  for (const { properties: p } of operating) {
    const name = text(p.OPERATING_AREA_NAME)
    const office = text(p.TIMBER_SALES_OFFICE_NAME)
    if (name) areas.set('bcts:' + name + ':' + office, { kind: 'bcts', name, ...(office ? { office } : {}) })
  }
  return [...areas.values()].sort(
    (a, b) =>
      b.kind.localeCompare(a.kind) || a.name.localeCompare(b.name) || (a.office ?? '').localeCompare(b.office ?? ''),
  )
}

const REST = 'https://maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_'

/** The box round an area. */
export async function readBounds(area: HomeArea, fetch: Fetch, signal?: AbortSignal): Promise<Bounds> {
  const query = new URLSearchParams({
    f: 'json',
    where:
      area.kind === 'tsa'
        ? 'TSA_NUMBER_DESCRIPTION=' + quote(area.name)
        : 'OPERATING_AREA_NAME=' +
          quote(area.name) +
          (area.office ? ' AND TIMBER_SALES_OFFICE_NAME=' + quote(area.office) : ''),
    returnExtentOnly: 'true',
    outSR: '4326',
  })
  const layer = area.kind === 'tsa' ? 'admin_boundaries/MapServer/78' : 'forest_tenure/MapServer/24'
  const response = await fetch(REST + layer + '/query?' + query, { signal })
  if (!response.ok) throw Error('The area’s outline could not be read (' + response.status + ').')
  const { extent } = (await response.json()) as { extent?: Record<string, unknown> }
  const box = [extent?.xmin, extent?.ymin, extent?.xmax, extent?.ymax].map(Number)
  if (!box.every(Number.isFinite)) throw Error('The area’s outline could not be found.')
  return box as Bounds
}
