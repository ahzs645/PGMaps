import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { testRegistry } from '@/lib/state/testing'
import { findReportRecipe } from './viaReport/recipes'
import { copyRecipe } from './viaReport/userRecipes'

const KEY = 'pgmaps:via-own-recipes:v1'

describe('your own recipes and the engine choices, kept in this browser', () => {
  const local = new Map<string, string>()
  let refuse = false
  beforeEach(() => {
    local.clear()
    refuse = false
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => local.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (refuse) throw Error('quota')
          local.set(key, value)
        },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reads, adds, replaces and deletes recipes under the same key, keeping an unreadable entry listed', async () => {
    local.set(KEY, JSON.stringify([{ id: 'broken' }]))
    const { ownRecipesAtom, ownRecipeEdits } = await import('./userRecipeStore')
    const registry = testRegistry()
    const edits = ownRecipeEdits(registry)
    expect(registry.get(ownRecipesAtom).own.unreadable).toHaveLength(1)
    const own = copyRecipe(findReportRecipe('form-2001-sheets')!, new Set())
    edits.put(own)
    expect(registry.get(ownRecipesAtom).own.recipes.map((recipe) => recipe.id)).toEqual([own.id])
    edits.put({ ...own, name: 'Renamed' })
    expect(registry.get(ownRecipesAtom).own.recipes.map((recipe) => recipe.name)).toEqual(['Renamed'])
    expect(JSON.parse(local.get(KEY)!)).toHaveLength(2)
    edits.remove({ index: 0 })
    edits.remove({ id: own.id })
    expect(JSON.parse(local.get(KEY)!)).toEqual([])
    refuse = true
    edits.put(own)
    expect(registry.get(ownRecipesAtom).own.writeError).toMatch(/did not keep your recipes/)
    expect(registry.get(ownRecipesAtom).own.recipes).toHaveLength(1)
    registry.dispose()
  })

  it('keeps the engine choices under their key, a patch at a time', async () => {
    const { engineBrowserOptionsAtom } = await import('./engineBrowserOptions')
    const registry = testRegistry()
    const before = registry.get(engineBrowserOptionsAtom)
    registry.set(engineBrowserOptionsAtom, { keepGrownTrees: !before.keepGrownTrees })
    const stored = JSON.parse(local.get('pgmaps.forestryVisuals.engineOptions')!)
    expect(stored.keepGrownTrees).toBe(!before.keepGrownTrees)
    expect(stored.render).toEqual(before.render)
    expect(registry.get(engineBrowserOptionsAtom).keepGrownTrees).toBe(!before.keepGrownTrees)
    registry.dispose()
  })
})
