/**
 * The visual quality page's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): what the
 * browser gives the page's portable atoms through `ToolState`. Everything else in `state/` is portable; the two stores
 * kept in `localStorage` (`engineBrowserOptions.ts`, `userRecipeStore.ts`) are web bindings where they are.
 *
 * Keep each `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by that literal.
 */
import type { Atom } from 'effect/reactivity'

import type { WorkerStarter } from '@/lib/state/worker'
import { createSampleScene, loadStoredScene, loadStoredSceneRevision, storeScene, type ForestryScene } from '../scene'
import { untouchedNewSite } from '../siteTransition'
import { loadCurrentScene, saveCurrentScene } from '../toolsStorage'
import { parseRenderHistory } from '../renderEstimate'
import { analysisWorkerAtom } from './analysis'
import { renderHistoryStoreAtom, type RenderHistoryStore } from './renders'
import { sceneStoreAtom, sceneValueAtom, type SceneStore } from './scene'

/** The scene kept in this browser: localStorage, and the tools database's `current` row (its own opener). */
const browserSceneStore: SceneStore = {
  storedRevision: loadStoredSceneRevision,
  load: loadCurrentScene,
  keep: storeScene,
  save: saveCurrentScene,
}

/** The scene the page opens on: the one kept in localStorage, or the worked example in place of an untouched site. */
function loadInitialScene(): ForestryScene {
  const stored = loadStoredScene()
  return stored && !untouchedNewSite(stored) ? stored : createSampleScene()
}

/** The analysis worker; a worker that cannot start says why. */
const analysisWorker: WorkerStarter = {
  start: () => {
    try {
      return new Worker(new URL('../analysis.worker.ts', import.meta.url), { type: 'module' })
    } catch (error) {
      throw Error(`Could not start the analysis worker: ${error instanceof Error ? error.message : String(error)}`)
    }
  },
}

/** This browser's timed background renders (`renderEstimate.ts`), under the key they have always had. */
const RENDER_HISTORY_KEY = 'pgmaps.forestryVisuals.renderHistory'
const browserRenderHistory: RenderHistoryStore = {
  load: () => {
    try {
      return parseRenderHistory(JSON.parse(window.localStorage.getItem(RENDER_HISTORY_KEY) ?? '[]'))
    } catch {
      return []
    }
  },
  save: (history) => {
    try {
      window.localStorage.setItem(RENDER_HISTORY_KEY, JSON.stringify(history))
    } catch {
      // Storage may be blocked: the estimates then stay on the library priors.
    }
  },
}

/** The page's starting values: read once, when the page mounts. */
export function visualQualityStart(): ReadonlyArray<readonly [Atom.Atom<unknown>, unknown]> {
  return [
    [sceneStoreAtom, browserSceneStore],
    [sceneValueAtom, loadInitialScene()],
    [analysisWorkerAtom, analysisWorker],
    [renderHistoryStoreAtom, browserRenderHistory],
  ]
}
