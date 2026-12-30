import manifest from '../radar-volume/el-reno.json'
import type { RadarVolume } from '../radar-volume/types'
import { hasRelief, reliefElevation, volumeRelief, type Relief } from './ground'
import { sectionGrid } from './section'
import { heightAt, terrainSurface } from './terrainSurface'
import { clamp, type StormSettings } from './types'
import { cellCenter } from './volume'

// Each of the nine archived KTLX Level II scans reports the same Message 31
// RVOL site elevation (i16 at +16, m MSL) and feedhorn height (u16 at +18, m AGL).
// Approximate alignment only: the 3DEP crop does not declare a vertical datum.
export const KTLX_ANTENNA_METRES = 369 + 19

export function hasTerrainProfile(volume: RadarVolume) {
  const { grid } = manifest
  return (
    !volume.satellite &&
    volume.site === manifest.site &&
    hasRelief(volume) &&
    volume.width === grid.width &&
    volume.height === grid.height &&
    volume.depth === grid.depth &&
    volume.topKm === grid.topKm &&
    volume.bottomKm === grid.bottomKm &&
    manifest.frames.some((frame) => volume.time === frame.time && volume.sourceUrl === manifest.source + frame.filename)
  )
}

/** Bilinear sample at southwest-origin fractions. Sources store north-first pixel centres. */
function sample({ width, height, metres }: Relief, x: number, y: number) {
  const u = clamp(x * width - 0.5, 0, width - 1)
  const v = clamp((1 - y) * height - 0.5, 0, height - 1)
  const left = Math.floor(u)
  const top = Math.floor(v)
  const right = Math.min(left + 1, width - 1)
  const row = (j: number) =>
    u === left
      ? metres[left + width * j]
      : metres[left + width * j] * (1 - (u - left)) + metres[right + width * j] * (u - left)
  return v === top ? row(top) : row(top) * (1 - (v - top)) + row(Math.min(top + 1, height - 1)) * (v - top)
}

/** Model and ETOPO terrain accompany their frames. El Reno requires its matching local DEM. */
export function terrainMetres(volume: RadarVolume, x: number, y: number) {
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return undefined
  const dem =
    volume.atmosphere || volume.terrain
      ? volumeRelief(volume)
      : hasTerrainProfile(volume)
        ? reliefElevation()
        : undefined
  if (!dem) return undefined
  const metres = sample(dem, x, y)
  return Number.isFinite(metres) ? metres : undefined
}

/** Height of zero on the weather axis, in metres above sea level. */
export function terrainDatum(volume: RadarVolume) {
  return volume.datum === 'asl' ? 0 : (volume.antennaMetres ?? (volume.site === 'KTLX' ? KTLX_ANTENNA_METRES : NaN))
}

export function terrainGeometry(volume: RadarVolume) {
  return terrainSurface(volumeRelief(volume), volume, terrainDatum(volume))
}

/** Negative fractions are physical terrain below the first radar layer. */
export function terrainFraction(volume: RadarVolume, x: number, y: number, agl = 0) {
  const surface = terrainGeometry(volume)
  return surface && heightAt(surface, x, y) + agl / surface.metres
}

/** One ground sample for each column shown in a vertical radar cross-section. */
export function terrainProfile(volume: RadarVolume, settings: StormSettings, dem: Relief) {
  if (
    (settings.section !== 'ew' && settings.section !== 'ns') ||
    (dem !== volume.terrain && !hasTerrainProfile(volume))
  )
    return undefined
  const { width, voxel } = sectionGrid(volume, settings)
  return Array.from({ length: width }, (_, column) => {
    const [x, y] = cellCenter(volume, voxel(column, 0))
    return sample(dem, x, y)
  })
}
