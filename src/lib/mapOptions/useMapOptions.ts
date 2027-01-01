import { useCallback, useEffect, useMemo, useState } from 'react'

import { DEFAULT_MAP_OPTIONS, parseMapOptions, serializeMapOptions, type MapOptions } from './mapOptions'

function readStored(storageKey: string, defaults: MapOptions): MapOptions {
  try {
    const stored = localStorage.getItem(storageKey)
    return stored == null ? defaults : parseMapOptions(stored, defaults)
  } catch {
    return defaults
  }
}

function writeStored(storageKey: string, options: MapOptions | null) {
  try {
    if (options) localStorage.setItem(storageKey, serializeMapOptions(options))
    else localStorage.removeItem(storageKey)
  } catch {
    /* Storage unavailable: the options hold for this session. */
  }
}

interface Held {
  key: string
  base: MapOptions
  options: MapOptions
  /** What the last change asks of storage: keep these options, forget them, or nothing (as read). */
  store: 'keep' | 'forget' | null
}

/**
 * A map's options, kept in this browser under `storageKey` (`pgmaps-<page>-map-options`) so the
 * page opens on them again. `defaults` are the page's own over `DEFAULT_MAP_OPTIONS`; a stored
 * field that is missing or not valid takes the default. Storage that is unavailable or throws
 * leaves the options for this session. Returns the options, a setter that takes the fields that
 * change (each change is checked by `parseMapOptions`, and two in one handler build on each other),
 * and a reset to the defaults that forgets the stored copy. Only a change is written, never the
 * defaults a page opened on, so a page that changes its defaults later reaches everyone who has
 * not set the options themselves.
 */
export function useMapOptions(
  storageKey: string,
  defaults?: Partial<MapOptions>,
): [MapOptions, (patch: Partial<MapOptions>) => void, () => void] {
  // A page usually passes its defaults as a literal: compare them by content, not identity.
  const defaultsText = defaults ? JSON.stringify(defaults) : ''
  const base = useMemo(() => parseMapOptions(defaultsText || DEFAULT_MAP_OPTIONS), [defaultsText])
  const [held, setHeld] = useState<Held>(() => ({
    key: storageKey,
    base,
    options: readStored(storageKey, base),
    store: null,
  }))
  // Another key, or other defaults, reads its own stored copy in the same render.
  let current = held
  if (held.key !== storageKey || held.base !== base) {
    current = { key: storageKey, base, options: readStored(storageKey, base), store: null }
    setHeld(current)
  }

  useEffect(() => {
    if (held.store) writeStored(held.key, held.store === 'keep' ? held.options : null)
  }, [held])

  const update = useCallback((patch: Partial<MapOptions>) => {
    setHeld((prev) => ({ ...prev, options: parseMapOptions({ ...prev.options, ...patch }, prev.base), store: 'keep' }))
  }, [])
  const reset = useCallback(() => {
    setHeld((prev) => ({ ...prev, options: prev.base, store: 'forget' }))
  }, [])
  return [current.options, update, reset]
}
