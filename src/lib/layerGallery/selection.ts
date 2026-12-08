/**
 * The layers a person has added from the gallery to one tool's map: which, in what order (first drawn on
 * top), shown or not, how opaque and in which style. Kept in this browser per tool, never in a project
 * or scene file. DOM and network free.
 */
import { defaultStyle, knownStyle } from './tileChoices'
import type { GalleryLayer } from './types'

export interface GalleryChoice {
  id: string
  visible: boolean
  /** 0.05–1. */
  opacity: number
  /** One of the layer's styles, or a tile layer's picks (`tileChoices.ts`); the first when the stored one is gone. */
  style: string
}

/** A map holds at most this many gallery layers: each is one more tile source asked for on every move. */
export const MAX_GALLERY_LAYERS = 8

export const MIN_GALLERY_OPACITY = 0.05

/** The browser key a tool keeps its choice under (`pgmaps-<storage>-…`, the interface kit's convention). */
export const galleryStorageKey = (storage: string) => `pgmaps-${storage}-layer-gallery`

export const defaultChoice = (layer: GalleryLayer): GalleryChoice => ({
  id: layer.id,
  visible: true,
  opacity: layer.opacity,
  style: defaultStyle(layer.access),
})

const clampOpacity = (value: number) => Math.min(1, Math.max(MIN_GALLERY_OPACITY, value))

/**
 * A stored choice read back tolerantly: entries for layers the catalogue no longer has, repeats and
 * entries past the limit are dropped; a style the layer no longer has falls back to its first.
 */
export function parseGalleryChoices(raw: unknown, find: (id: string) => GalleryLayer | null): GalleryChoice[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const choices: GalleryChoice[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const v = entry as Record<string, unknown>
    if (typeof v.id !== 'string' || seen.has(v.id)) continue
    const layer = find(v.id)
    if (!layer) continue
    seen.add(v.id)
    const fallback = defaultChoice(layer)
    choices.push({
      id: v.id,
      visible: typeof v.visible === 'boolean' ? v.visible : true,
      opacity: typeof v.opacity === 'number' && Number.isFinite(v.opacity) ? clampOpacity(v.opacity) : fallback.opacity,
      style: typeof v.style === 'string' && knownStyle(layer.access, v.style) ? v.style : fallback.style,
    })
    if (choices.length === MAX_GALLERY_LAYERS) break
  }
  return choices
}

/** Adds a layer on top. Unchanged when it is already there or the map holds `MAX_GALLERY_LAYERS`. */
export function addChoice(choices: readonly GalleryChoice[], layer: GalleryLayer): GalleryChoice[] {
  if (choices.some((c) => c.id === layer.id) || choices.length >= MAX_GALLERY_LAYERS) return [...choices]
  return [defaultChoice(layer), ...choices]
}

export const removeChoice = (choices: readonly GalleryChoice[], id: string) => choices.filter((c) => c.id !== id)

export function updateChoice(
  choices: readonly GalleryChoice[],
  id: string,
  patch: Partial<Omit<GalleryChoice, 'id'>>,
): GalleryChoice[] {
  return choices.map((c) =>
    c.id === id
      ? { ...c, ...patch, ...(patch.opacity !== undefined ? { opacity: clampOpacity(patch.opacity) } : {}) }
      : c,
  )
}

/** Moves a layer up (−1, drawn higher) or down (+1); unchanged at either end. */
export function moveChoice(choices: readonly GalleryChoice[], id: string, delta: -1 | 1): GalleryChoice[] {
  const index = choices.findIndex((c) => c.id === id)
  const target = index + delta
  if (index < 0 || target < 0 || target >= choices.length) return [...choices]
  const next = [...choices]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
