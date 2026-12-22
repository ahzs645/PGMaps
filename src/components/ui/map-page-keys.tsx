/**
 * A page's own map keys. They act as the shared camera keys do (`MapCameraKeys`): on the map under the
 * pointer or holding focus, never while typing, in a dialog or with Ctrl, Cmd or Alt held; and the `?`
 * list shows them under the page's own heading. N, U, R and ? are every map's: a page's key may not be one.
 */
import { useEffect, useRef } from 'react'
import type * as MapLibreGL from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { keyBelongsElsewhere, mapCameraAction } from '@/lib/geo/mapCameraKeys'

export interface MapPageKey {
  /** One key as `KeyboardEvent.key` gives it; letters in either case. */
  key: string
  /** What the `?` list says it does. */
  action: string
  run: () => void
}

export interface MapPageKeys {
  group: string
  keys: readonly MapPageKey[]
}

const pageKeys = new WeakMap<MapLibreGL.Map, MapPageKeys>()

/** The keys the page gave this map, for the `?` list, read when it opens. */
export const pageKeysOf = (map: MapLibreGL.Map | null | undefined): MapPageKeys | undefined =>
  map ? pageKeys.get(map) : undefined

/** Render inside `<Map>`. */
export function MapPageKeyBindings({ group, keys }: MapPageKeys) {
  const { map } = useMap()
  const latest = useRef(keys)
  useEffect(() => {
    latest.current = keys
    if (!map) return
    const entry = { group, keys }
    pageKeys.set(map, entry)
    return () => {
      if (pageKeys.get(map) === entry) pageKeys.delete(map)
    }
  }, [map, group, keys])
  useEffect(() => {
    if (!map) return
    const container = map.getContainer()
    let hovered = false
    const enter = () => {
      hovered = true
    }
    const leave = () => {
      hovered = false
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (event.ctrlKey || event.metaKey || event.altKey || mapCameraAction(event)) return
      if (keyBelongsElsewhere(event.target as Element | null)) return
      if (!hovered && !container.contains(document.activeElement)) return
      const pressed = event.key.toLowerCase()
      const entry = latest.current.find(({ key }) => key.toLowerCase() === pressed)
      if (!entry) return
      event.preventDefault()
      entry.run()
    }
    container.addEventListener('pointermove', enter)
    container.addEventListener('pointerleave', leave)
    window.addEventListener('keydown', keydown)
    return () => {
      container.removeEventListener('pointermove', enter)
      container.removeEventListener('pointerleave', leave)
      window.removeEventListener('keydown', keydown)
    }
  }, [map])
  return null
}
