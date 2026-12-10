/**
 * The road designer's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**):
 * the browser's capabilities, given to the portable atoms in `state/` through `ToolState`'s initial
 * values (`roadDesignerBindings`). Everything else in `state/` is portable.
 *
 * Keep each `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal.
 */
import { preferenceStorageAtom, type PreferenceStorage } from './preferences'

/** `localStorage`, read and written at the time of each call, so a browser that refuses still opens. */
const browserPreferences: PreferenceStorage = {
  read: (key) => localStorage.getItem(key),
  write: (key, text) => localStorage.setItem(key, text),
  remove: (key) => localStorage.removeItem(key),
}

/** The browser's capabilities, as `ToolState`'s initial values. */
export const roadDesignerBindings = [
  [preferenceStorageAtom, browserPreferences],
] as const
