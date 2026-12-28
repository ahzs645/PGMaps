/**
 * Every layer the gallery offers: one JSON file each in `sources/`, read when the module loads. Adding a
 * layer is adding a file there (format in `types.ts`, checked by `parse.ts`; `layerGallery.test.ts`
 * fails on a file that does not read). DOM and network free.
 */
import { parseGalleryLayer } from './parse'
import { GALLERY_THEME_LABELS, GALLERY_THEMES, type GalleryLayer, type GalleryTheme } from './types'

const files = import.meta.glob('./sources/*.json', { eager: true, import: 'default' }) as Record<string, unknown>

/** Problems with built-in files, by file; empty when every file reads. */
export const GALLERY_PROBLEMS: Record<string, string[]> = {}

export const GALLERY_LAYERS: readonly GalleryLayer[] = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([path, raw]) => {
    const { layer, problems } = parseGalleryLayer(raw)
    if (problems.length) GALLERY_PROBLEMS[path] = problems
    return layer ? [layer] : []
  })

const byId = new Map(GALLERY_LAYERS.map((layer) => [layer.id, layer]))

export const galleryLayer = (id: string): GalleryLayer | null => byId.get(id) ?? null

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

/** Whether a layer matches every word of a search, in its name, description, theme, keywords or BCGW name. */
export function matchesSearch(layer: GalleryLayer, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = fold(
    [
      layer.label,
      layer.detail,
      GALLERY_THEME_LABELS[layer.theme],
      ...layer.keywords,
      layer.access.kind === 'wms' ? layer.access.layer : '',
      // A tile layer is found by any of its options (a species, a period).
      ...(layer.access.kind === 'tiles' ? layer.access.choices.flatMap((c) => c.options.map((o) => o.label)) : []),
    ].join(' '),
  )
  return words.every((word) => haystack.includes(word))
}

/** Layers grouped by theme in the themes' order, each group by label; empty groups left out. */
export function layersByTheme(
  layers: readonly GalleryLayer[] = GALLERY_LAYERS,
): { theme: GalleryTheme; label: string; layers: GalleryLayer[] }[] {
  return GALLERY_THEMES.map((theme) => ({
    theme,
    label: GALLERY_THEME_LABELS[theme],
    layers: layers.filter((layer) => layer.theme === theme).sort((a, b) => a.label.localeCompare(b.label)),
  })).filter((group) => group.layers.length)
}
