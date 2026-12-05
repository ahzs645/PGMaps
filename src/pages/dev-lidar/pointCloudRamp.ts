/**
 * The point cloud's colours, chosen from the application's ramps (`COLOR_RAMPS` and the person's
 * own gradients) rather than maplibre-gl-lidar's eleven built-in ones. The plugin colours points by
 * a colormap name looked up in its exported `COLORMAPS` table each time it colours, so the chosen
 * ramp is written there under a name of its own and that name is selected. No DOM or network
 * access.
 */
import { COLOR_RAMPS } from '@pgmaps/geo-toolkit/scales/colorRamps'

/** The plugin's colormap name that holds the ramp chosen in PGMaps' point cloud panel. */
export const POINT_RAMP_COLORMAP = 'pgmaps-points'

export interface PointRampChoice {
  /** A `COLOR_RAMPS` id, or a custom ramp's id (`isCustomRampId`). */
  ramp: string
  reverse: boolean
  /** A custom ramp's anchors, kept with the choice so it draws without the ramp store. */
  rampColors?: readonly string[]
}

export const DEFAULT_POINT_RAMP: PointRampChoice = { ramp: 'viridis', reverse: false }

/** The anchors the choice draws with, low to high; an unknown id falls back to the default ramp. */
export function pointRampColors(choice: PointRampChoice): string[] {
  const anchors =
    choice.rampColors && choice.rampColors.length >= 2
      ? choice.rampColors
      : (COLOR_RAMPS.find((ramp) => ramp.id === choice.ramp) ?? COLOR_RAMPS[0]).colors
  const colors = [...anchors]
  return choice.reverse ? colors.reverse() : colors
}

/** `#rrggbb` (or `#rgb`) anchors as the plugin's `[r, g, b]` ramp; anything unreadable is left out. */
export function pluginRamp(colors: readonly string[]): [number, number, number][] {
  const ramp: [number, number, number][] = []
  for (const color of colors) {
    const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1]
    if (!hex) continue
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex
    ramp.push([0, 2, 4].map((start) => parseInt(full.slice(start, start + 2), 16)) as [number, number, number])
  }
  return ramp
}
