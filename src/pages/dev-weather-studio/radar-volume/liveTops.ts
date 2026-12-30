import { loadSatellitePatch } from '../imagery/satellite'
import {
  catalogue,
  cloudAcquisition,
  nominalScan,
  type SatelliteBounds,
  type SatelliteGrid,
  type SatelliteSource,
} from '../imagery/satelliteGrid'
import { stationGrid } from './grid'
import { pairTops } from './pair'
import { radarSites } from './sites'
import { BUCKET } from './sources'
import type { RadarVolume } from './types'

interface CompanionRequest {
  source: SatelliteSource
  site: string
  time: number
  bounds: SatelliteBounds
}

/** Only public Unidata station scans are eligible. A local Level II file
 * never has a source URL, even if its name looks like a NOAA object key. */
export function companionRequest(scan: RadarVolume): CompanionRequest | null {
  const { site, radar, sourceUrl, antennaMetres } = scan
  const first = Date.parse(scan.time)
  if (
    !sourceUrl ||
    !radar ||
    !radarSites[site] ||
    site === 'PGUA' || // Guam is beyond the GOES-West limb.
    !Number.isInteger(antennaMetres) ||
    antennaMetres == null ||
    antennaMetres < -100 ||
    antennaMetres > 13_000 ||
    !(first >= Date.UTC(2019, 3, 2) && first < Date.parse(scan.endTime ?? ''))
  )
    return null

  const iso = new Date(first).toISOString()
  const date = iso.slice(0, 10).replace(/-/g, '/')
  const key = site + date.replace(/\//g, '') + '_' + iso.slice(11, 19).replace(/:/g, '')
  const prefix = [BUCKET, date, site, key].join('/')
  if (!sourceUrl.startsWith(prefix) || !/^_V0[3-6](?:\.gz)?$/.test(sourceUrl.slice(prefix.length))) return null

  const expected = stationGrid(radar)
  if (
    scan.width !== expected.width ||
    scan.height !== expected.height ||
    !expected.bounds.every((edge, index) => Math.abs(scan.bounds[index] - edge) < 1e-7)
  )
    return null

  // Nearest nominal ABI longitude (75°W or 137°W). Use the ten-minute
  // Mode 6 era only and omit older GOES-17 West acquisitions.
  const source = radar.longitude < -106 ? 'goes' : 'goes-east'
  const time = nominalScan(first)
  const platform = catalogue(source, time).site
  if (platform === 'GOES-17') return null
  return { source, site: platform, time, bounds: scan.bounds }
}

/** Require the actual file coverage, nominal slot and published key to agree.
 * The volume may finish after the satellite acquisition. Neither clock is shifted. */
export function pairCompanion(scan: RadarVolume, grid: SatelliteGrid): RadarVolume {
  const request = companionRequest(scan)
  if (!request || scan.antennaMetres == null) throw new Error('A public Level II station scan is required.')
  const { host, prefix } = catalogue(request.source, request.time)
  const file = cloudAcquisition(grid.sourceUrl.slice(host.length + prefix.length))
  if (
    !grid.sourceUrl.startsWith(host + prefix) ||
    !file ||
    file.site !== request.site ||
    file.mode !== 6 ||
    file.start !== Date.parse(grid.startTime) ||
    file.end !== Date.parse(grid.endTime) ||
    nominalScan(file.start) !== request.time ||
    Date.parse(grid.time) !== request.time ||
    grid.site !== request.site ||
    grid.source !== request.source
  )
    throw new Error('The GOES platform or acquisition time does not match this radar scan.')
  if (
    grid.width !== scan.width ||
    grid.height !== scan.height ||
    !scan.bounds.every((edge, index) => grid.bounds[index] === edge)
  )
    throw new Error('The GOES scan does not cover the radar footprint.')
  return pairTops(scan, grid, scan.antennaMetres)
}

/** Called only on user request. No local-file coordinates or times go to NOAA. */
export async function loadCompanion(scan: RadarVolume, signal?: AbortSignal): Promise<RadarVolume> {
  const request = companionRequest(scan)
  if (!request) throw new Error('Choose a public Level II station scan with GOES coverage and antenna elevation.')
  const target = { width: scan.width, height: scan.height }
  const grid = await loadSatellitePatch({ ...request, target }, Date.parse(scan.time), signal)
  signal?.throwIfAborted()
  return pairCompanion(scan, grid)
}
