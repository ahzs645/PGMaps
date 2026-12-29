/**
 * The GeoTIFF formats a person can save a raster in, and how each suits the kind of raster being
 * saved: bare earth (elevation), canopy height (height), classes, or other measured values. The
 * picker (`RasterFormatField`) lists a kind's formats in this order, marks the recommended one, and
 * shows each one's storage saving and speed from `formatMeasurements.json`, measured with the very
 * encoders the browser runs (`scripts/geotiff/measure-formats.ts`). Change a format or a kind here and
 * measure again. Guide: `docs/raster-file-formats.md`.
 *
 * No DOM and no network.
 */
import measurements from './formatMeasurements.json' with { type: 'json' }
import type { TiffFormat } from './writeGeoTiff'

export type RasterKind = 'elevation' | 'height' | 'classes' | 'values'
export type RasterFormatId =
  | 'lerc-deflate'
  | 'lerc-zstd'
  | 'lerc'
  | 'zstd-predictor'
  | 'zstd'
  | 'deflate-predictor'
  | 'deflate'
  | 'lzw-predictor'
  | 'lzw'
  | 'packbits'
  | 'none'

export interface RasterFormatInfo {
  label: string
  /** One line on what it does. */
  summary: string
  codec: TiffFormat['codec']
  predictor?: 2 | 3
  /** LERC: written within the kind's stated error; every other format is exact. */
  withinError?: boolean
  /** Which readers open it, where older ones cannot: shown under the picker. */
  readers?: string
  /** ArcMap cannot open it, so it is never the recommendation, however small. */
  notInArcMap?: boolean
}

const LERC_READERS = 'Needs ArcGIS 10.3 or QGIS with GDAL 2.4 (2018) or newer.'

export const RASTER_FORMATS: Record<RasterFormatId, RasterFormatInfo> = {
  'lerc-deflate': {
    label: 'LERC + DEFLATE',
    summary: "Esri's limited-error compression, then DEFLATE: the smallest file, every cell within the stated error.",
    codec: 'lerc-deflate',
    withinError: true,
    readers: LERC_READERS,
  },
  'lerc-zstd': {
    label: 'LERC + ZSTD',
    summary:
      "Esri's limited-error compression, then ZSTD: about as small as LERC + DEFLATE, quicker to open elsewhere.",
    codec: 'lerc-zstd',
    withinError: true,
    readers: 'Needs QGIS with GDAL 2.4 (2018) or newer; ArcMap cannot open it.',
    notInArcMap: true,
  },
  lerc: {
    label: 'LERC',
    summary: "Esri's limited-error compression alone: quick to read, every cell within the stated error.",
    codec: 'lerc',
    withinError: true,
    readers: LERC_READERS,
  },
  'zstd-predictor': {
    label: 'ZSTD + predictor',
    summary: 'Zstandard after each cell is stored as its change from the cell beside it: exact.',
    codec: 'zstd',
    predictor: 3,
    readers: 'Needs QGIS with GDAL 2.3 (2018) or newer; ArcMap cannot open it.',
    notInArcMap: true,
  },
  zstd: {
    label: 'ZSTD',
    summary: 'Zstandard, a newer zip method, on the cells as they are: exact, quick to open.',
    codec: 'zstd',
    readers: 'Needs QGIS with GDAL 2.3 (2018) or newer; ArcMap cannot open it.',
    notInArcMap: true,
  },
  'deflate-predictor': {
    label: 'DEFLATE + predictor',
    summary: 'DEFLATE after each cell is stored as its change from the cell beside it: exact.',
    codec: 'deflate',
    predictor: 3,
  },
  deflate: { label: 'DEFLATE', summary: 'The zip method on the cells as they are: exact.', codec: 'deflate' },
  'lzw-predictor': {
    label: 'LZW + predictor',
    summary: 'LZW after each cell is stored as its change from the cell beside it: exact.',
    codec: 'lzw',
    predictor: 3,
  },
  lzw: { label: 'LZW', summary: 'The oldest common TIFF compression: exact, read by almost anything.', codec: 'lzw' },
  packbits: {
    label: 'PackBits',
    summary: 'Runs of equal bytes only: exact, quick, small only for flat rasters.',
    codec: 'packbits',
  },
  none: { label: 'Uncompressed', summary: 'The cells as they are: exact, the largest file.', codec: 'none' },
}

export interface RasterKindInfo {
  label: string
  /** The largest change LERC may make to a float cell, in the raster's units; 0 keeps it exact. */
  lercMaxError: number
  /** How that error reads to a person. */
  errorText: string
  /** The formats offered. The picker lists the recommended one first, then the rest smallest first. */
  formats: RasterFormatId[]
}

export const RASTER_KINDS: Record<RasterKind, RasterKindInfo> = {
  elevation: {
    label: 'Elevation (bare earth)',
    lercMaxError: 0.005,
    errorText: 'within 5 mm',
    formats: [
      'lerc-deflate',
      'lerc-zstd',
      'lerc',
      'zstd-predictor',
      'deflate-predictor',
      'lzw-predictor',
      'zstd',
      'deflate',
      'lzw',
      'packbits',
      'none',
    ],
  },
  height: {
    label: 'Canopy height',
    lercMaxError: 0.005,
    errorText: 'within 5 mm',
    formats: [
      'lerc-deflate',
      'lerc-zstd',
      'lerc',
      'zstd',
      'deflate',
      'zstd-predictor',
      'deflate-predictor',
      'lzw',
      'lzw-predictor',
      'packbits',
      'none',
    ],
  },
  classes: {
    label: 'Classes',
    lercMaxError: 0,
    errorText: 'exact',
    formats: [
      'deflate',
      'deflate-predictor',
      'zstd',
      'zstd-predictor',
      'lerc-deflate',
      'lerc-zstd',
      'lzw',
      'lzw-predictor',
      'packbits',
      'lerc',
      'none',
    ],
  },
  values: {
    label: 'Measured values',
    lercMaxError: 0,
    errorText: 'exact',
    formats: [
      'deflate-predictor',
      'deflate',
      'zstd-predictor',
      'zstd',
      'lzw-predictor',
      'lzw',
      'lerc-deflate',
      'lerc-zstd',
      'packbits',
      'lerc',
      'none',
    ],
  },
}

/** The writer's format for a kind's choice. */
export function formatFor(kind: RasterKind, id: RasterFormatId): TiffFormat {
  const info = RASTER_FORMATS[id]
  const format: TiffFormat = { codec: info.codec }
  if (info.predictor) format.predictor = info.predictor
  if (info.withinError) format.maxError = RASTER_KINDS[kind].lercMaxError
  return format
}

/** Speeds (million cells a second, in Node, as the browser runs them) for two and three marks. */
export const SPEED_MARKS = { two: 8, three: 25 } as const
/**
 * The recommendation passes over a format that writes or reads slower than this: about a quarter of a
 * second for each million cells (a 1 km LiDAR tile at 1 m).
 */
export const SLOWEST_RECOMMENDED = 4

export interface RasterFormatRating {
  id: RasterFormatId
  label: string
  summary: string
  /** Share of the uncompressed file saved, in percent; negative when the file is larger. */
  savedPercent: number
  /** The file's size as a share of the uncompressed cells. */
  sizeShare: number
  /** 1 to 3 marks for writing and for reading. */
  writeSpeed: 1 | 2 | 3
  readSpeed: 1 | 2 | 3
  /** Million cells a second, writing and reading in the browser. */
  writeRate: number
  readRate: number
  exact: boolean
  /** "exact" or the kind's error, as the picker shows it. */
  accuracy: string
  /** Which readers open it, where older ones cannot. */
  readers?: string
  recommended: boolean
}

interface Measured {
  bytes: number
  writeMs: number
  readMs: number
  maxError: number
}
const MEASURED = measurements as unknown as {
  source: string
  measuredOn: string
  uncompressedBytes: Record<RasterKind, number>
  cells: Record<RasterKind, number>
  results: Record<RasterKind, Partial<Record<RasterFormatId, Measured>>>
}

export const FORMAT_MEASUREMENTS_SOURCE = `${MEASURED.source}, measured ${MEASURED.measuredOn}`

const marks = (rate: number): 1 | 2 | 3 => (rate >= SPEED_MARKS.three ? 3 : rate >= SPEED_MARKS.two ? 2 : 1)

/**
 * The recommended format for a kind: the smallest file among those not slow to write or read and that
 * ArcMap opens (ZSTD is offered, never recommended).
 */
export function recommendedFormat(kind: RasterKind): RasterFormatId {
  const rows = ratingsWithout(kind).filter((r) => !RASTER_FORMATS[r.id].notInArcMap)
  const quick = rows.filter((r) => r.writeRate >= SLOWEST_RECOMMENDED && r.readRate >= SLOWEST_RECOMMENDED)
  return (quick.length ? quick : rows).reduce((best, r) => (r.sizeShare < best.sizeShare ? r : best)).id
}

function ratingsWithout(kind: RasterKind): Omit<RasterFormatRating, 'recommended'>[] {
  const raw = MEASURED.uncompressedBytes[kind]
  // Saving is measured against the same file uncompressed (its edge tiles padded, as GDAL pads them).
  const uncompressed = MEASURED.results[kind]?.none?.bytes ?? raw
  const info = RASTER_KINDS[kind]
  return info.formats.flatMap((id) => {
    const m = MEASURED.results[kind]?.[id]
    if (!m) return []
    const format = RASTER_FORMATS[id]
    const cells = MEASURED.cells[kind] / 1e6
    const writeRate = cells / Math.max(m.writeMs / 1000, 1e-6)
    const readRate = cells / Math.max(m.readMs / 1000, 1e-6)
    const exact = !format.withinError || info.lercMaxError === 0 || m.maxError === 0
    return [
      {
        id,
        label: format.label,
        summary: format.summary,
        sizeShare: m.bytes / raw,
        savedPercent: Math.round((1 - m.bytes / uncompressed) * 100),
        writeSpeed: marks(writeRate),
        readSpeed: marks(readRate),
        writeRate: Math.round(writeRate * 10) / 10,
        readRate: Math.round(readRate * 10) / 10,
        exact,
        accuracy: exact ? 'exact' : info.errorText,
        readers: format.readers,
      },
    ]
  })
}

/** Every format offered for a kind with its measured marks: the recommended one, then smallest first. */
export function formatRatings(kind: RasterKind): RasterFormatRating[] {
  const best = recommendedFormat(kind)
  const rows = ratingsWithout(kind).map((r) => ({ ...r, recommended: r.id === best }))
  return [
    ...rows.filter((r) => r.recommended),
    ...rows.filter((r) => !r.recommended).sort((a, b) => a.sizeShare - b.sizeShare),
  ]
}

export function isRasterFormatId(value: unknown): value is RasterFormatId {
  return typeof value === 'string' && value in RASTER_FORMATS
}

/** A file's extension stays `.tif` whatever the format; this names it for a README. */
export function formatDescription(kind: RasterKind, id: RasterFormatId): string {
  const info = RASTER_FORMATS[id]
  const accuracy =
    info.withinError && RASTER_KINDS[kind].lercMaxError > 0 ? `, every cell ${RASTER_KINDS[kind].errorText}` : ', exact'
  return `${info.label}${accuracy}`
}
