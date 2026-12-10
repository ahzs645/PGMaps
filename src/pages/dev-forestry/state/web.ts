/**
 * The visual quality page's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): what the
 * browser gives the page's portable atoms through `ToolState`. Everything else in `state/` is portable; the two stores
 * kept in `localStorage` (`engineBrowserOptions.ts`, `userRecipeStore.ts`) are web bindings where they are.
 */
import type { Atom } from 'effect/reactivity'

/** The page's starting values: read once, when the page mounts. */
export function visualQualityStart(): ReadonlyArray<readonly [Atom.Atom<unknown>, unknown]> {
  return []
}
