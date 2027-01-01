/**
 * One tool's gallery layers, kept in this browser under `pgmaps-<storage>-layer-gallery`. Never part of
 * a project, scene or saved file. docs/layer-gallery.md.
 */
import { useCallback, useMemo, useState } from 'react'
import { galleryLayer } from '@/lib/layerGallery/catalogue'
import {
  MAX_GALLERY_LAYERS,
  addChoice,
  galleryStorageKey,
  moveChoice,
  parseGalleryChoices,
  removeChoice,
  updateChoice,
  type GalleryChoice,
} from '@/lib/layerGallery/selection'
import type { GalleryLayer } from '@/lib/layerGallery/types'

export interface GalleryEntry {
  choice: GalleryChoice
  layer: GalleryLayer
}

export interface LayerGalleryState {
  /** Top first: the first is drawn above the others. */
  entries: GalleryEntry[]
  has: (id: string) => boolean
  /** True when the map holds `MAX_GALLERY_LAYERS` and no other can be added. */
  full: boolean
  add: (layer: GalleryLayer) => void
  remove: (id: string) => void
  update: (id: string, patch: Partial<Omit<GalleryChoice, 'id'>>) => void
  move: (id: string, delta: -1 | 1) => void
}

function readStored(key: string, initial: readonly GalleryChoice[]): GalleryChoice[] {
  try {
    const stored = localStorage.getItem(key)
    return parseGalleryChoices(stored === null ? initial : JSON.parse(stored), galleryLayer)
  } catch {
    return [...initial]
  }
}

export function useLayerGallery(storage: string, initial: readonly GalleryChoice[] = []): LayerGalleryState {
  const key = galleryStorageKey(storage)
  const [choices, setChoices] = useState(() => readStored(key, initial))
  const change = useCallback(
    (next: (current: GalleryChoice[]) => GalleryChoice[]) =>
      setChoices((current) => {
        const value = next(current)
        try {
          localStorage.setItem(key, JSON.stringify(value))
        } catch {
          // A browser that keeps nothing keeps the layers for this visit.
        }
        return value
      }),
    [key],
  )
  const entries = useMemo(
    () => choices.flatMap((choice) => (galleryLayer(choice.id) ? [{ choice, layer: galleryLayer(choice.id)! }] : [])),
    [choices],
  )
  const has = useCallback((id: string) => choices.some((c) => c.id === id), [choices])
  const add = useCallback((layer: GalleryLayer) => change((c) => addChoice(c, layer)), [change])
  const remove = useCallback((id: string) => change((c) => removeChoice(c, id)), [change])
  const update = useCallback(
    (id: string, patch: Partial<Omit<GalleryChoice, 'id'>>) => change((c) => updateChoice(c, id, patch)),
    [change],
  )
  const move = useCallback((id: string, delta: -1 | 1) => change((c) => moveChoice(c, id, delta)), [change])
  const full = choices.length >= MAX_GALLERY_LAYERS
  // One object while nothing changes, so a frame or a memo that holds it changes only with the layers.
  return useMemo(
    () => ({ entries, has, full, add, remove, update, move }),
    [entries, has, full, add, remove, update, move],
  )
}
