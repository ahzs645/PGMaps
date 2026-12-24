/**
 * The illustrated map's forest hatch. The generator lives in the toolkit
 * (`@pgmaps/geo-toolkit/patterns`), where map sheets, MapLibre layers and other projects share it;
 * these names keep the illustration's own vocabulary. The output is unchanged: the same seed and
 * options give the same strokes, byte for byte.
 */
import {
  DEFAULT_ORGANIC_HATCH,
  DEFAULT_PATCH_HATCH,
  DEFAULT_RIDGE_HATCH,
  organicHatchSvgGroup,
  organicHatchSwatchSvg,
  patchHatchSvgGroup,
  ridgeHatchSvgGroup,
  type OrganicHatchOptions,
  type OrganicHatchStroke,
  type PatchHatchOptions,
} from '@pgmaps/geo-toolkit/patterns'

/**
 * Which strokes a field keeps, for a coverage edge of whole strokes: `keep` decides by each
 * stroke's middle, and `key` names what it tests (the coverage and land), for the field cache.
 */
export interface HatchStrokeFilter {
  key: string
  keep: (stroke: OrganicHatchStroke) => boolean
}

export type HatchOptions = OrganicHatchOptions

/**
 * The last few hatch fields built, by generator, extent and options. A field is a pure function
 * of those, and the page 8 one takes 1.6 s to build: changing a label, a road or the channel gap
 * must not build it again. Each entry is a few megabytes of SVG, so the cache keeps only a few.
 */
const HATCH_CACHE_ENTRIES = 4
const hatchCache = new Map<string, string>()
function cachedField(kind: string, width: number, height: number, input: object, build: () => string): string {
  const key = `${kind}|${width}|${height}|${JSON.stringify(input)}`
  const kept = hatchCache.get(key)
  if (kept !== undefined) {
    // Most recently used last, so the oldest is the first key.
    hatchCache.delete(key)
    hatchCache.set(key, kept)
    return kept
  }
  const built = build()
  hatchCache.set(key, built)
  while (hatchCache.size > HATCH_CACHE_ENTRIES) hatchCache.delete(hatchCache.keys().next().value!)
  return built
}

export const DEFAULT_HATCH_OPTIONS: Readonly<HatchOptions> = DEFAULT_ORGANIC_HATCH

/**
 * Returns explicit cubic strokes in a color-inheriting SVG group.
 * The caller clips to land intersected with forest and applies any illustration
 * clearances. Labels can use independent halos. Coordinates share origin (0,0).
 * Non-positive/non-finite extents return an empty group; finite extents cap at
 * 4096. Excessive requests increase spacing throughout the field, reported in
 * data-effective-spacing/data-budget-limited, without truncating bottom rows.
 */
export const buildHatchPaths = (
  width: number,
  height: number,
  input: Partial<HatchOptions> = {},
  filter?: HatchStrokeFilter,
): string =>
  cachedField(filter ? `contour|${filter.key}` : 'contour', width, height, input, () =>
    organicHatchSvgGroup(width, height, input, filter ? { keep: filter.keep } : undefined),
  )

/** A standalone 600 x 360 vector sample in the map's source-reproduction color. */
export const buildHatchSwatchSvg = (options: Partial<HatchOptions> = {}): string => organicHatchSwatchSvg(options)

/**
 * The page 8 reference's own hatch: the field drawn patch by patch, fitted to the brand
 * guidelines' northern hatch at this artboard's scale (see `@pgmaps/geo-toolkit/patterns`).
 */
export type PatchHatchStyleOptions = PatchHatchOptions
export const DEFAULT_PAGE8_HATCH_OPTIONS: Readonly<PatchHatchOptions> = DEFAULT_PATCH_HATCH

/** The page 8 patch field over a `width` × `height` artboard, as a colour-inheriting SVG group. */
export const buildPatchHatchPaths = (
  width: number,
  height: number,
  input: Partial<PatchHatchOptions> = {},
  filter?: HatchStrokeFilter,
): string =>
  cachedField(filter ? `patch|${filter.key}` : 'patch', width, height, input, () =>
    patchHatchSvgGroup(width, height, input, filter ? { keep: filter.keep } : undefined),
  )

/** A standalone 600 × 360 sample of the page 8 patch field. */
export function buildPatchHatchSwatchSvg(options: Partial<PatchHatchOptions> = {}): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 600 360" color="#BCC454">' +
    '<title>Page 8 patch hatching</title>' +
    '<desc>Short strokes on stacked, waving ribbons, drawn patch by patch with each patch leaning its own way; fitted to the northern hatch of the brand guidelines, page 8. Authored geometry, not a raster trace.</desc>' +
    '<rect width="600" height="360" fill="white"/>' +
    patchHatchSvgGroup(600, 360, options) +
    '</svg>'
  )
}

/**
 * Page 8's hatch as that drawing is built, from its white lines: rows like hills one behind another,
 * strokes running from line to line (`ridge-hatch.ts` in the toolkit). The nearest to page 8 of the
 * three styles (`scripts/illustrated-map/judge-hatch.py`).
 */
export const DEFAULT_RIDGE_HATCH_OPTIONS: Readonly<HatchOptions> = DEFAULT_RIDGE_HATCH

/** The ridge field over a `width` × `height` artboard, as a colour-inheriting SVG group. */
export const buildRidgeHatchPaths = (
  width: number,
  height: number,
  input: Partial<HatchOptions> = {},
  filter?: HatchStrokeFilter,
): string =>
  cachedField(filter ? `ridge|${filter.key}` : 'ridge', width, height, input, () =>
    ridgeHatchSvgGroup(width, height, input, filter ? { keep: filter.keep } : undefined),
  )

/** A standalone 600 × 360 sample of the ridge field. */
export function buildRidgeHatchSwatchSvg(options: Partial<HatchOptions> = {}): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 600 360" color="#BCC454">' +
    '<title>Page 8 ridge hatching</title>' +
    '<desc>Strokes running from one rolling white line to the next, in rows that swell, pinch to a wedge and stop like hills one behind another; fitted to the northern hatch of the brand guidelines, page 8. Authored geometry, not a raster trace.</desc>' +
    '<rect width="600" height="360" fill="white"/>' +
    ridgeHatchSvgGroup(600, 360, options) +
    '</svg>'
  )
}
