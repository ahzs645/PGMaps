/**
 * What this browser's user chose for the engines: kept in the browser's storage, never in a scene or a project,
 * because it is about this computer (its disk), not the assessment. The rules and the URL are in
 * `externalRenderers.ts`; this is only the stored value and a hook that follows it.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'

import {
  DEFAULT_ENGINE_BROWSER_OPTIONS,
  parseEngineBrowserOptions,
  type EngineBrowserOptions,
  type RoadRendererId,
} from './externalRenderers'
import {
  DEFAULT_ENGINE_RENDER_OPTIONS,
  parseEngineRenderOptions,
  type EngineRenderOptions,
} from './engineRenderOptions'

type StoredOptions = EngineBrowserOptions & { render: Record<Exclude<RoadRendererId, 'pgmaps'>, EngineRenderOptions> }
const DEFAULT_OPTIONS: StoredOptions = {
  ...DEFAULT_ENGINE_BROWSER_OPTIONS,
  render: {
    worldgen: { ...DEFAULT_ENGINE_RENDER_OPTIONS },
    nanite: { ...DEFAULT_ENGINE_RENDER_OPTIONS },
    smartimposter: { ...DEFAULT_ENGINE_RENDER_OPTIONS },
  },
}

const STORAGE_KEY = 'pgmaps.forestryVisuals.engineOptions'

function readStored(): StoredOptions {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')
    return {
      ...parseEngineBrowserOptions(raw),
      render: {
        worldgen: parseEngineRenderOptions(raw?.render?.worldgen),
        nanite: parseEngineRenderOptions(raw?.render?.nanite),
        smartimposter: parseEngineRenderOptions(raw?.render?.smartimposter),
      },
    }
  } catch {
    // Storage blocked or unreadable: the defaults, for this page only.
    return DEFAULT_OPTIONS
  }
}

/**
 * This browser's engine choices, an atom of the page's registry (`docs/state-atoms.md`, **`useSyncExternalStore`
 * stores**): read from storage on first use and again when another tab of this browser changes them (the same
 * choice); a patch written is kept, or kept for the visit when storage is blocked. A web binding: it is kept in
 * `localStorage`.
 */
export const engineBrowserOptionsAtom = Atom.writable(
  (get): StoredOptions => {
    if (typeof window === 'undefined') return DEFAULT_OPTIONS
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) get.setSelf(readStored())
    }
    window.addEventListener('storage', onStorage)
    get.addFinalizer(() => window.removeEventListener('storage', onStorage))
    return readStored()
  },
  (ctx, patch: Partial<StoredOptions>) => {
    const next = { ...ctx.get(engineBrowserOptionsAtom), ...patch }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: the choice still holds until the page is left.
    }
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:engine-browser-options'))

/** This browser's engine choices, following any change made here or in another tab. */
export const useEngineBrowserOptions = (): StoredOptions => useAtomValue(engineBrowserOptionsAtom)

/** Changes some of this browser's engine choices, keeping the rest. */
export const useSetEngineBrowserOptions = () => useAtomSet(engineBrowserOptionsAtom)
