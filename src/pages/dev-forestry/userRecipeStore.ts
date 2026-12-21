/**
 * Your own VIA report recipes, kept in this browser (`localStorage`) for every assessment on this machine, as the
 * printed logo is: never in a scene or a project file. A recipe file shares one with another browser
 * (`viaReport/userRecipes.ts`). Every stored recipe is checked again on read; one this PGMaps can no longer build (a part
 * since removed) is listed with why, never built or dropped silently.
 */
import { useAtomValue } from '@effect/atom-react'
import { Atom, type AtomRegistry } from 'effect/reactivity'
import { useMemo } from 'react'

import { useToolRegistry } from '@/lib/state/web/ToolState'

import type { ReportRecipe } from './viaReport/recipes'
import { readOwnRecipe, storedRecipe } from './viaReport/userRecipes'

const STORAGE_KEY = 'pgmaps:via-own-recipes:v1'

export type OwnRecipes = {
  recipes: readonly ReportRecipe[]
  /** Stored recipes that no longer read, each with why, so the reviewer can delete them. */
  unreadable: ReadonlyArray<{ index: number; error: string }>
  /** Storage refused the last write (private window, quota): what was changed lasts only while the page is open. */
  writeError: string | null
}

/** The entries as stored, and what they read as. */
type Kept = { raw: unknown[]; own: OwnRecipes }

function keptOf(raw: unknown[], writeError: string | null): Kept {
  const recipes: ReportRecipe[] = []
  const unreadable: Array<{ index: number; error: string }> = []
  raw.forEach((entry, index) => {
    const read = readOwnRecipe(entry)
    if (read.recipe) recipes.push(read.recipe)
    else unreadable.push({ index, error: read.error })
  })
  return { raw, own: { recipes, unreadable, writeError } }
}

function readRaw(): unknown[] {
  try {
    const text = window.localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = text ? JSON.parse(text) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Your own recipes, an atom of the page's registry (`docs/state-atoms.md`, **`useSyncExternalStore` stores**): read
 * from this browser on first use and again when another tab writes them. Writing the raw entries keeps them, or keeps
 * them for the visit with `writeError` when the browser refuses. A web binding: it is kept in `localStorage`.
 */
export const ownRecipesAtom = Atom.writable(
  (get): Kept => {
    if (typeof window === 'undefined') return keptOf([], null)
    // Another tab changed them: read them again.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) get.setSelf(keptOf(readRaw(), null))
    }
    window.addEventListener('storage', onStorage)
    get.addFinalizer(() => window.removeEventListener('storage', onStorage))
    return keptOf(readRaw(), null)
  },
  (ctx, raw: unknown[]) => {
    let writeError: string | null = null
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(raw))
    } catch (error) {
      writeError = `This browser did not keep your recipes (${error instanceof Error ? error.message : 'storage refused'}): they last while the page is open. Share each one as a file to keep it.`
    }
    ctx.setSelf(keptOf(raw, writeError))
  },
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:own-recipes'))

/** Adds a recipe, or replaces the stored one with its id; deletes one by id, or an unreadable entry by its place. */
export type OwnRecipeEdits = {
  put: (recipe: ReportRecipe) => void
  remove: (target: { id: string } | { index: number }) => void
}

/** The edits, over the registry's recipes as they stand when each is made. */
export function ownRecipeEdits(registry: AtomRegistry.AtomRegistry): OwnRecipeEdits {
  const raw = () => registry.get(ownRecipesAtom).raw
  return {
    put: (recipe) => {
      const value = storedRecipe(recipe)
      const entries = raw()
      const at = entries.findIndex((entry) => (entry as { id?: unknown } | null)?.id === recipe.id)
      registry.set(
        ownRecipesAtom,
        at < 0 ? [...entries, value] : entries.map((entry, index) => (index === at ? value : entry)),
      )
    },
    remove: (target) =>
      registry.set(
        ownRecipesAtom,
        raw().filter((entry, index) =>
          'id' in target ? (entry as { id?: unknown } | null)?.id !== target.id : index !== target.index,
        ),
      ),
  }
}

/** Your own recipes, as stored in this browser, kept current across tabs. */
export const useOwnRecipes = (): OwnRecipes => useAtomValue(ownRecipesAtom).own

/** The edits to your own recipes; the same object on every render. */
export function useOwnRecipeEdits(): OwnRecipeEdits {
  const registry = useToolRegistry()
  return useMemo(() => ownRecipeEdits(registry), [registry])
}
