/**
 * The workbench's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the rule library as this
 * browser holds it (`src/lib/legal/library.ts`: the bundled releases and the ones installed here, in IndexedDB), given
 * to the portable atoms through `ToolState`.
 */
import { defaults, installPacks, loadLibrary } from '@/lib/legal/library'
import { libraryAtom, packLibraryAtom, type PackLibrary } from './workbench'

const browserLibrary: PackLibrary = { load: loadLibrary, install: installPacks }

/** The browser's bindings, as `ToolState`'s initial values. */
export const workbenchWebBindings = [
  [packLibraryAtom, browserLibrary],
  [libraryAtom, defaults],
] as const
