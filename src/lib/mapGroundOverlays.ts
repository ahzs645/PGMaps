/**
 * The ground a map can show under its own drawing: hill shading, contours and slope. DOM-free apart
 * from the one stored choice, so the rules can be tested without a map.
 */
import { SLOPE, SLOPE_BREAKS } from '@/lib/forestry/openGround/classes'

export const GROUND_OVERLAYS = ['relief', 'contours', 'slope'] as const
export type GroundOverlay = (typeof GROUND_OVERLAYS)[number]
export type GroundShown = Record<GroundOverlay, boolean>
export const NO_GROUND: GroundShown = { relief: false, contours: false, slope: false }

/** What was kept in this browser. Anything else there is left out. */
export function parseGround(text: string | null): GroundShown {
  try {
    const kept: unknown = JSON.parse(text ?? '[]')
    return Array.isArray(kept)
      ? (Object.fromEntries(GROUND_OVERLAYS.map((id) => [id, kept.includes(id)])) as GroundShown)
      : NO_GROUND
  } catch {
    return NO_GROUND
  }
}
export const serializeGround = (shown: GroundShown) => JSON.stringify(GROUND_OVERLAYS.filter((id) => shown[id]))

const degrees = (percent: number) => (Math.atan(percent / 100) * 180) / Math.PI
/** The open ground map's slope classes in degrees, with ground under the first break left clear. */
export const FOREST_SLOPE_CLASSES = SLOPE_BREAKS.map((from, i) => ({
  min: degrees(from),
  ...(SLOPE_BREAKS[i + 1] ? { max: degrees(SLOPE_BREAKS[i + 1]) } : {}),
  color: SLOPE[i + 2].color,
  label: SLOPE[i + 2].label,
}))
