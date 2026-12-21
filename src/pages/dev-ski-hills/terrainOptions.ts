import {
  ASPECT_SECTORS,
  type AspectSector,
  type MapOptions,
  type TerrainAnalysisKind,
} from '@/lib/mapOptions/mapOptions'

/**
 * The terrain analysis on the ski map (`docs/ski-hills.md`, Terrain layers): the shared
 * `MapOptionsPanel` and `MapTerrainAnalysis` in a skier's words, with each hill's own elevation
 * band from `hills.ts`. No DOM access.
 */

/** The kinds the ski map offers, in this order. */
export const SKI_TERRAIN_KINDS: readonly TerrainAnalysisKind[] = [
  'slope',
  'aspect',
  'elevation',
  'custom',
  'flat',
  'shade',
]

/** A hill's own elevation band (`terrainBand` in `hills.ts`): approximate, a starting point only. */
export interface TerrainBand {
  minElevation: number
  maxElevation: number
  /** What the band is, for the legend: "alpine, above about 1,900 m". */
  label: string
}

/** The aspects as a reader names them: one arc "N–E", a list "N, E, S", "all aspects" or "no aspect". */
export function aspectText(aspects: readonly AspectSector[]): string {
  const chosen = ASPECT_SECTORS.filter((sector) => aspects.includes(sector))
  if (!chosen.length) return 'no aspect'
  if (chosen.length === ASPECT_SECTORS.length) return 'all aspects'
  if (chosen.length === 1) return chosen[0]
  // One unbroken arc round the compass reads as its two ends, clockwise.
  const on = ASPECT_SECTORS.map((sector) => chosen.includes(sector))
  const starts = on.flatMap((isOn, i) =>
    isOn && !on[(i + ASPECT_SECTORS.length - 1) % ASPECT_SECTORS.length] ? [i] : [],
  )
  if (starts.length === 1) {
    const first = starts[0]
    const last = (first + chosen.length - 1) % ASPECT_SECTORS.length
    return `${ASPECT_SECTORS[first]}–${ASPECT_SECTORS[last]}`
  }
  return chosen.join(', ')
}

/** Steep enough to call the custom filter's slopes "steep": the lower edge of avalanche terrain's usual range. */
const STEEP_FROM_DEGREES = 30

/** The custom filter's chip, which follows its slope and aspects: "Steep N–E slopes", "N–E slopes 20–30°". */
export function customTerrainLabel(options: Pick<MapOptions, 'minSlope' | 'maxSlope' | 'aspects'>): string {
  const aspects = aspectText(options.aspects)
  if (aspects === 'no aspect') return 'Custom filter (no aspect chosen)'
  const where = aspects === 'all aspects' ? '' : `${aspects} `
  if (options.minSlope >= STEEP_FROM_DEGREES) return `Steep ${where}slopes`
  const text = `${where}slopes ${options.minSlope}–${options.maxSlope}°`
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The ski map's names for the terrain kinds (`MapOptionsPanel`'s `labels`). */
export function skiTerrainLabels(
  options: Pick<MapOptions, 'minSlope' | 'maxSlope' | 'aspects'>,
): Record<TerrainAnalysisKind, string> {
  return {
    slope: 'Slope angle (avalanche terrain)',
    aspect: 'Aspect',
    elevation: 'Elevation band (e.g. treeline)',
    custom: customTerrainLabel(options),
    flat: 'Low-angle terrain',
    shade: 'Sun and shade',
  }
}

/**
 * The ski map's option defaults for a hill: contours on, no terrain analysis, and the hill's own
 * elevation band. Only defaults: a band the person sets is kept (per hill, `useMapOptions`).
 */
export function skiMapDefaults(band: TerrainBand | null): Partial<MapOptions> {
  return {
    contours: true,
    terrainAnalysis: null,
    ...(band && { minElevation: band.minElevation, maxElevation: band.maxElevation }),
  }
}

/** The hill's band is the one shown, so the legend can say what it is. */
export const showsHillBand = (options: Pick<MapOptions, 'minElevation' | 'maxElevation'>, band: TerrainBand | null) =>
  !!band && options.minElevation === band.minElevation && options.maxElevation === band.maxElevation

/** Inputs shared by the web tiles and Field’s bundled hill grid. */
export const skiTerrainFilter = (options: MapOptions) => ({
  minElevation: options.minElevation,
  maxElevation: options.maxElevation,
  minSlope: options.minSlope,
  maxSlope: options.maxSlope,
  aspects: options.aspects,
})
