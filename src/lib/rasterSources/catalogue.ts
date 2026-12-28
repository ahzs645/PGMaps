/**
 * Every built-in raster source: one JSON file each in `sources/`, read when the module loads. Adding a
 * source is adding a file there (format in `types.ts`, checked by `parse.ts`; `catalogue.test.ts` fails
 * on a file that does not read). A source a person brings joins the list in their browser only.
 */
import { parseRasterSource } from './parse'
import { RASTER_THEME_LABELS, type RasterSource, type RasterTheme } from './types'

const files = import.meta.glob('./sources/*.json', { eager: true, import: 'default' }) as Record<string, unknown>

/** Problems with built-in files, by file; empty when every file reads. */
export const CATALOGUE_PROBLEMS: Record<string, string[]> = {}

export const RASTER_SOURCES: readonly RasterSource[] = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([path, raw]) => {
    const { source, problems } = parseRasterSource(raw)
    if (problems.length) CATALOGUE_PROBLEMS[path] = problems
    return source ? [source] : []
  })

/** Order within a theme: drawn sources first, in this order where named, then the rest by label. */
const ORDER = [
  'meta-chm-v2',
  'eth-2020',
  'own-chm',
  'esa-cci-biomass',
  'hansen-loss',
  'io-lulc-annual',
  'esa-worldcover',
]

export function rasterSource(id: string, extra: readonly RasterSource[] = []) {
  return [...RASTER_SOURCES, ...extra].find((s) => s.id === id) ?? null
}

/** The sources of some themes, grouped by theme, drawn ones first. */
export function sourcesByTheme(themes: readonly RasterTheme[], extra: readonly RasterSource[] = []) {
  const all = [...RASTER_SOURCES, ...extra]
  const rank = (s: RasterSource) => {
    const i = ORDER.indexOf(s.id)
    return (s.access.kind === 'none' ? 1000 : 0) + (i < 0 ? 500 : i)
  }
  return themes
    .map((theme) => ({
      theme,
      label: RASTER_THEME_LABELS[theme],
      sources: all.filter((s) => s.theme === theme).sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label)),
    }))
    .filter((group) => group.sources.length)
}
