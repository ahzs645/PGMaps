import { distinct, int, list, object, text } from '@/lib/jsonGuards'
import type { FetchFn } from '@/lib/state/services'
import { reportSites, type StatusReport } from './reports'

export type StatusFeed = {
  asOf: string
  active: StatusReport[]
  count?: number
  year?: number
}

export const service =
  'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/BCWS_ActiveFires_PublicView/FeatureServer/0'
const limit = 1000
const params = new URLSearchParams({
  where: "FIRE_STATUS <> 'Out' AND FIRE_TYPE = 'Fire'",
  outFields: 'FIRE_YEAR,FIRE_NUMBER,FIRE_TYPE,FIRE_STATUS,FIRE_CAUSE,CURRENT_SIZE,INCIDENT_NAME,GEOGRAPHIC_DESCRIPTION',
  outSR: '4326',
  f: 'geojson',
  resultRecordCount: String(limit),
})

/** Current status is an independent, bounded service read. A failed or capped reply cannot clear the map. */
export function activeReports(input: unknown, readAt: Date): StatusFeed {
  const result = object(input, 'BCWS response')
  const metadata = result.properties ? object(result.properties, 'BCWS metadata') : {}
  if (
    result.error ||
    result.type !== 'FeatureCollection' ||
    result.exceededTransferLimit ||
    metadata.exceededTransferLimit
  )
    throw Error('BCWS did not supply a complete list.')
  const items = list(result.features, 'Active fire records', limit - 1)
  const active = items.map((item) => {
    const feature = object(item, 'Active fire')
    const props = object(feature.properties, 'Active fire details')
    const code = text(props.FIRE_NUMBER, 'Fire number')
    const status = text(props.FIRE_STATUS, 'Status')
    const year = int(props.FIRE_YEAR, 'Fire year', 1900, readAt.getUTCFullYear() + 1)
    if (status === 'Out' || props.FIRE_TYPE !== 'Fire') throw Error('Unexpected fire status.')
    const area = props.CURRENT_SIZE
    const location = feature.geometry ? object(feature.geometry, 'Fire point') : null
    const point = location?.type === 'Point' ? location.coordinates : null
    let at: number[] | null = null
    if (Array.isArray(point)) {
      const [x, y] = point
      if (Number.isFinite(x) && Number.isFinite(y) && x >= -141 && x <= -110 && y >= 47 && y <= 61) at = [x, y]
    }
    const label = (props.INCIDENT_NAME !== code && props.INCIDENT_NAME) || props.GEOGRAPHIC_DESCRIPTION || code
    return {
      code,
      status,
      year,
      at,
      title: text(label, 'Fire name', 400),
      cause: typeof props.FIRE_CAUSE === 'string' ? props.FIRE_CAUSE : null,
      area: typeof area === 'number' && Number.isFinite(area) && area >= 0 ? area : null,
    }
  })
  distinct(
    active.map((row) => row.year + '-' + row.code),
    'Duplicate fire report.',
  )
  return { asOf: readAt.toISOString(), active }
}

export async function requestStatus(fetch: FetchFn, signal: AbortSignal, checked: Date): Promise<StatusFeed> {
  const init = { signal, credentials: 'omit', cache: 'no-store' } as const
  const response = await fetch(service + '/query?' + params, init)
  if (!response.ok) throw Error('BCWS request failed.')
  return activeReports(await response.json(), checked)
}

const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Vancouver',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})
export function snapshotAt(asOf: string) {
  return 'Snapshot ' + dateFormat.format(new Date(asOf))
}
export function asOf(status: StatusFeed) {
  return status.count === undefined ? 'Checked ' + dateFormat.format(new Date(status.asOf)) : snapshotAt(status.asOf)
}

export function activeSites(status: StatusFeed) {
  return reportSites(status.active, asOf(status))
}
