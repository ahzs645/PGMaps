/**
 * Reads a raster source file (built in, or one a person brings) and says what is wrong with it,
 * field by field, rather than guessing. A preset style is resolved here, so the block sheet's canopy
 * colours stay defined once (`CANOPY_HEIGHT_CLASSES`). DOM and network free.
 */
import { CANOPY_HEIGHT_CLASSES } from '@/lib/forestry/blockSheet/styles'
import { styleProblems } from './style'
import { RASTER_THEME_LABELS, type RasterAccess, type RasterSource, type RasterStyle, type RasterTheme } from './types'

/** The version a source file states (`"format": "pgmaps-raster-source/1"`); absent is read as 1. */
export const RASTER_SOURCE_FORMAT = 'pgmaps-raster-source/1'

const ACCESS_KINDS: RasterAccess['kind'][] = [
  'cog',
  'cog-tiles',
  'stac',
  'quadkey-cog',
  'esri-tiled-image',
  'files',
  'none',
]
/** A file this site serves itself. */
const sitePath = (value: unknown) =>
  typeof value === 'string' && /^\/data\/[\w./-]+$/.test(value) && !value.includes('..')
const httpsUrl = (value: unknown) => typeof value === 'string' && /^https:\/\/\S+$/.test(value)

/** A preset style resolved, or the style as given. */
export function resolveStyle(style: unknown): RasterStyle | null {
  if (!style || typeof style !== 'object') return null
  const s = style as { kind?: string; preset?: string }
  if (s.kind === 'preset')
    return s.preset === 'block-sheet-canopy'
      ? { kind: 'classes', classes: CANOPY_HEIGHT_CLASSES.map((c) => ({ ...c })) }
      : null
  return s.kind === 'classes' || s.kind === 'categories' || s.kind === 'ramp' ? (style as RasterStyle) : null
}

export function parseRasterSource(raw: unknown): { source: RasterSource | null; problems: string[] } {
  const problems: string[] = []
  if (!raw || typeof raw !== 'object') return { source: null, problems: ['The file is not a raster source.'] }
  const v = raw as Record<string, unknown>
  if (v.format !== undefined && v.format !== RASTER_SOURCE_FORMAT)
    problems.push(`"format" is ${String(v.format)}; this version reads ${RASTER_SOURCE_FORMAT}.`)
  for (const field of ['id', 'label', 'detail', 'credit', 'licence'] as const)
    if (typeof v[field] !== 'string' || !(v[field] as string).trim()) problems.push(`"${field}" is missing.`)
  if (typeof v.id === 'string' && !/^[a-z0-9:-]+$/.test(v.id)) problems.push('"id" may hold only a–z, 0–9, : and -.')
  if (!httpsUrl(v.page)) problems.push('"page" must be an https link to the dataset.')
  if (typeof v.theme !== 'string' || !(v.theme in RASTER_THEME_LABELS))
    problems.push(`"theme" must be one of ${Object.keys(RASTER_THEME_LABELS).join(', ')}.`)
  const access = v.access as Record<string, unknown> | undefined
  if (!access || !ACCESS_KINDS.includes(access.kind as RasterAccess['kind']))
    problems.push(`"access.kind" must be one of ${ACCESS_KINDS.join(', ')}.`)
  else {
    if (access.kind === 'cog' && !httpsUrl(access.url) && !sitePath(access.url))
      problems.push('"access.url" must be an https link to a GeoTIFF.')
    if (access.kind === 'esri-tiled-image' && !httpsUrl(access.url))
      problems.push('"access.url" must be an https link to an ImageServer.')
    if (access.kind === 'cog-tiles') {
      if (!httpsUrl(access.template)) problems.push('"access.template" must be an https link with {lat} and {lon}.')
      else if (!/\{lat/.test(access.template as string) || !/\{lon/.test(access.template as string))
        problems.push('"access.template" must name the tile with {lat} and {lon}.')
      if (!(Number(access.tileDeg) > 0)) problems.push('"access.tileDeg" must be the tile side in degrees.')
      if (access.corner !== 'nw' && access.corner !== 'sw') problems.push('"access.corner" must be "nw" or "sw".')
    }
    if (access.kind === 'stac') {
      if (!httpsUrl(access.api)) problems.push('"access.api" must be an https STAC API.')
      if (typeof access.collection !== 'string' || typeof access.asset !== 'string')
        problems.push('"access.collection" and "access.asset" are needed.')
    }
    if (access.kind === 'quadkey-cog' && (!httpsUrl(access.template) || !/\{quadkey\}/.test(access.template as string)))
      problems.push('"access.template" must be an https link with {quadkey}.')
  }
  const readable = access?.kind !== 'none'
  const style = resolveStyle(v.style)
  if (readable) {
    if (!style) problems.push('"style" must be classes, categories, a ramp or a preset.')
    else problems.push(...styleProblems(style))
    const values = v.values as Record<string, unknown> | undefined
    if (!values || typeof values.unit !== 'string') problems.push('"values.unit" is missing.')
    if (!values || !['uint8', 'uint16', 'float32'].includes(values.type as string))
      problems.push('"values.type" must be uint8, uint16 or float32.')
  } else if (typeof v.unavailable !== 'string')
    problems.push('A source that cannot be read needs "unavailable": why not.')
  if (v.years !== undefined && (!Array.isArray(v.years) || !v.years.every((y) => Number.isInteger(y))))
    problems.push('"years" must be a list of years.')
  if (problems.length) return { source: null, problems }
  return {
    source: {
      ...(v as unknown as RasterSource),
      theme: v.theme as RasterTheme,
      ...(style ? { style } : {}),
    },
    problems: [],
  }
}
