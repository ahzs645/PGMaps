import { fetchJson } from '@/lib/fetchJson'
import { reading, text, timed } from './bcFeed'

export const ARCHIVE_NETWORKS = [
  'FEM',
  'PA',
  'EGG',
  'SPARTAN',
  'ASCENT',
  'EPA IMPROVE',
  'EPA CSN STN',
  'EPA NATTS',
  'EPA NCORE',
  'EPA NEAR ROAD',
  'EPA PAMS',
] as const
export type ArchiveNetwork = (typeof ARCHIVE_NETWORKS)[number]

export const MANIFEST = '/data/manifest.json'
export const DIRECTORY = '/data/monitors/all.json'

export interface ArchiveSite {
  id: string
  network: ArchiveNetwork
  name: string
  region: string
  lat: number
  lng: number
  status: string
  sourceTime: string
  pm25: number | null
}

export function isMonitoring(network: ArchiveNetwork) {
  return network === 'PA' || network === 'EGG' || network === 'FEM'
}

// This column has no UTC offset. Validate the calendar fields without ever
// projecting the source's wall clock onto the weather timeline.
function sourceTime(value: string) {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) return ''
  const iso = value.replace(' ', 'T') + '.000Z'
  const date = new Date(iso)
  return Number.isFinite(+date) && date.toISOString() === iso ? value : ''
}

export function parseDirectory(manifest: unknown, data: unknown) {
  const { generatedAt, totals } = (manifest ?? {}) as { generatedAt?: string; totals?: { all?: number } }
  const generated = Date.parse(text(generatedAt))
  if (
    !Number.isFinite(generated) ||
    new Date(generated).toISOString() !== generatedAt ||
    !Array.isArray(data) ||
    !data.length ||
    totals?.all !== data.length
  )
    throw new Error('AQMap archive and manifest do not match.')

  const sites = new Map<ArchiveNetwork, ArchiveSite[]>()
  const seen = new Set<string>()
  for (const row of data) {
    if (!row || !ARCHIVE_NETWORKS.includes(row.network) || row.metadata?.simulated || row.simulated) continue
    const { network, latitude: lat, longitude: lng } = row
    const id = text(row.id)
    const name = text(row.name)
    const key = network + ':' + id
    if (
      !id ||
      !name ||
      seen.has(key) ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 85.051129 ||
      Math.abs(lng) > 180
    )
      continue
    seen.add(key)
    // Supplemental networks are site inventories. Their operating dates
    // and parameters do not imply a concentration or an observation time.
    const time = isMonitoring(network) && row.source === 'monitors.csv' ? sourceTime(text(row.dateObserved)) : ''
    const group = sites.get(network) ?? []
    group.push({
      id,
      name,
      network,
      lat,
      lng,
      region: text(row.province ?? row.state),
      status: text(row.status),
      sourceTime: time,
      pm25: time ? reading(row.pm25Recent) : null,
    })
    sites.set(network, group)
  }
  for (const group of sites.values()) group.sort((a, b) => a.name.localeCompare(b.name))
  return { generated, sites }
}

export async function loadDirectory(signal: AbortSignal) {
  // Use the source snapshot directly. The AQMap demo hook adds simulated values.
  await Promise.resolve()
  signal.throwIfAborted()
  const request = timed(signal)
  const [manifest, data] = await Promise.all([fetchJson(MANIFEST, request), fetchJson(DIRECTORY, request)])
  signal.throwIfAborted()
  return parseDirectory(manifest, data)
}
