import { describe, expect, it } from 'vitest'
import measurements from './formatMeasurements.json' with { type: 'json' }
import {
  RASTER_FORMATS,
  RASTER_KINDS,
  formatFor,
  formatRatings,
  recommendedFormat,
  type RasterKind,
} from './tiffFormats'

const KINDS = Object.keys(RASTER_KINDS) as RasterKind[]

describe('raster file formats', () => {
  it('has a measurement for every format each kind offers', () => {
    expect([...measurements.formats].sort()).toEqual(Object.keys(RASTER_FORMATS).sort())
    for (const kind of KINDS)
      expect(
        formatRatings(kind)
          .map((r) => r.id)
          .sort(),
      ).toEqual([...RASTER_KINDS[kind].formats].sort())
  })

  it('recommends LERC + DEFLATE for bare earth and canopy height, as the storage test found', () => {
    expect(recommendedFormat('elevation')).toBe('lerc-deflate')
    expect(recommendedFormat('height')).toBe('lerc-deflate')
    // ZSTD is smaller than DEFLATE on measured values, but ArcMap cannot open it.
    expect(recommendedFormat('values')).toBe('deflate')
    for (const kind of ['elevation', 'height', 'classes', 'values'] as const)
      expect(RASTER_FORMATS[recommendedFormat(kind)].notInArcMap).toBeFalsy()
  })

  it('lists the recommended format first, then smallest first, and keeps LERC within the stated error', () => {
    for (const kind of KINDS) {
      const rows = formatRatings(kind)
      expect(rows[0].recommended).toBe(true)
      expect(rows.filter((r) => r.recommended)).toHaveLength(1)
      const rest = rows.slice(1).map((r) => r.sizeShare)
      expect(rest).toEqual([...rest].sort((a, b) => a - b))
      const lerc = (measurements.results as Record<string, Record<string, { maxError: number }>>)[kind]['lerc-deflate']
      expect(lerc.maxError).toBeLessThanOrEqual(RASTER_KINDS[kind].lercMaxError + 1e-4)
    }
  })

  it('writes LERC within the kind’s error and never with a predictor', () => {
    expect(formatFor('elevation', 'lerc-deflate')).toEqual({ codec: 'lerc-deflate', maxError: 0.005 })
    expect(formatFor('classes', 'lerc')).toEqual({ codec: 'lerc', maxError: 0 })
    expect(formatFor('values', 'deflate-predictor')).toEqual({ codec: 'deflate', predictor: 3 })
  })
})
