import { withTrails } from './cores'
import { radarSites } from './sites'
import type { RadarSelection, RadarVolume } from './types'

export const BUCKET = 'https://unidata-nexrad-level2.s3.amazonaws.com'
export const MAX_FILES = 9
export const SITE_PATTERN = /^[A-Z][A-Z0-9]{3}$/
const LOOKBACK_MS = 3 * 3600_000

export type ScanRequest = { site: string; count: number; at: number } | { files: File[] }
export type ScanReply = { progress: string } | { selection: RadarSelection } | { error: string }

function dayPrefix(site: string, at: number) {
  return new Date(at).toISOString().slice(0, 10).replace(/-/g, '/') + '/' + site + '/'
}

/** Ignore metadata objects, incomplete names and scans outside the selected window. */
export function scanKeys(xml: string, site: string, at: number) {
  const matches = xml.matchAll(
    /<Key>(\d{4}\/\d{2}\/\d{2}\/([A-Z0-9]{4})\/\2(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})_V0[3-6](?:\.gz)?)<\/Key>/g,
  )
  const keys = new Set<string>()
  for (const [, key, id, y, m, d, h, min, sec] of matches) {
    const time = Date.parse(`${y}-${m}-${d}T${h}:${min}:${sec}Z`)
    if (id === site && time <= at && time >= at - LOOKBACK_MS && key.startsWith(dayPrefix(site, time))) {
      keys.add(key)
    }
  }
  return [...keys].sort()
}

/** Unidata keys and their YYYY/MM/DD directory are both UTC. */
export async function findScans(site: string, count: number, at: number) {
  if (!SITE_PATTERN.test(site) || ![1, 3, 6].includes(count) || !Number.isFinite(at)) {
    throw new Error('Choose a valid station, date and scan count.')
  }
  const days = new Set([dayPrefix(site, at), dayPrefix(site, at - LOOKBACK_MS)])
  const keys: string[] = []
  for (const day of days) {
    const response = await fetch(`${BUCKET}/?prefix=${day}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`Cannot list ${site} scans (HTTP ${response.status}).`)
    keys.push(...scanKeys(await response.text(), site, at))
    if (keys.length >= count) break
  }
  if (!keys.length)
    throw new Error(`No ${site} Level II scans within three hours of this time. Try another station or time.`)
  return keys.sort().slice(-count)
}

export function scanSelection(volumes: RadarVolume[], remoteSite?: string): RadarSelection {
  if (!volumes.length) throw new Error('No scans were decoded.')
  const site = remoteSite ?? volumes[0].site
  if (volumes.some((volume) => volume.site !== site)) throw new Error('Use scans from a single radar station.')
  const sorted = [...volumes].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
  const times = sorted.map((volume) => volume.time)
  if (new Set(times).size !== times.length) throw new Error('Select scans with different start times.')
  return {
    kind: remoteSite ? 'recent' : 'file',
    site,
    title: radarSites[site] ?? site,
    source: remoteSite ? 'https://registry.opendata.aws/noaa-nexrad/' : '',
    volumes: withTrails(sorted),
    times,
  }
}
