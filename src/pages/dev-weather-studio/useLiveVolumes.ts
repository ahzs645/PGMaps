import { gfsAtmosphereReason, loadGfsAtmosphere, matchesGfsAtmosphere, type ForecastRun } from './forecast'
import type { RadarVolume } from './radar-volume'
import { companionRequest, loadCompanion } from './radar-volume/liveTops'
import { useFrameDownload } from './useFrameDownload'

export function useGfsProfile(run: ForecastRun | null, index: number) {
  const gfs = run?.model === 'gfs_native' ? run : null
  const time = gfs?.times[index]
  const reason = gfs && time != null ? gfsAtmosphereReason(gfs) : undefined
  // Changing the displayed scalar or map wind level can create another run
  // object for the very same forecast. Share the full column in that case.
  const key = gfs && time != null && !reason ? JSON.stringify([gfs.issuedAt, time, gfs.grid]) : null
  const download = useFrameDownload(key, async (signal) => {
    if (!gfs) throw new Error('Choose a GFS forecast first.')
    const profile = await loadGfsAtmosphere(gfs, index, signal)
    if (!matchesGfsAtmosphere(gfs, index, profile))
      throw new Error('The GFS profile did not match the selected run and time.')
    return profile
  })
  return { ...download, time, reason }
}

/** Never send local file metadata to NOAA. The explicit request is offered
 * only for a validated recent archive scan. Keep the raw radar on failure. */
export function useRecentTops(scan: RadarVolume | null) {
  const request = scan ? companionRequest(scan) : null
  const download = useFrameDownload(request ? scan : null, async (signal) => {
    if (!scan) throw new Error('Select a recent radar scan first.')
    return loadCompanion(scan, signal)
  })
  return { ...download, request }
}
