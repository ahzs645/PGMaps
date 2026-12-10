/**
 * The visual quality page's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): what the
 * browser gives the page's portable atoms through `ToolState`. Everything else in `state/` is portable; the two stores
 * kept in `localStorage` (`engineBrowserOptions.ts`, `userRecipeStore.ts`) are web bindings where they are.
 */
import type { Atom } from 'effect/reactivity'

import { createSampleScene, loadStoredScene, loadStoredSceneRevision, storeScene, type ForestryScene } from '../scene'
import { untouchedNewSite } from '../siteTransition'
import { loadCurrentScene, saveCurrentScene } from '../toolsStorage'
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

/** The page's starting values: read once, when the page mounts. */
export function visualQualityStart(): ReadonlyArray<readonly [Atom.Atom<unknown>, unknown]> {
  return [
    [sceneStoreAtom, browserSceneStore],
    [sceneValueAtom, loadInitialScene()],
  ]
}
