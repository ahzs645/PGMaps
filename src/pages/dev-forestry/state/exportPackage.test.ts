import { describe, expect, it } from 'vitest'

import { testRegistry } from '@/lib/state/testing'
import {
  CLOSED_EXPORT,
  exportOpeningAtom,
  figureRendererAtom,
  openedOn,
  openedOnPackage,
  packageRecipeIdAtom,
  withOpen,
} from './exportPackage'

describe("Save & export's opener and the package's choices", () => {
  it('opens on an output, on the package keeping the last output, and closes keeping both', () => {
    const onNote = openedOn('fs1252')
    expect(onNote).toEqual({ open: true, initialOutput: 'fs1252', initialPackage: false })
    const onPackage = openedOnPackage(withOpen(onNote, false))
    expect(onPackage).toEqual({ open: true, initialOutput: 'fs1252', initialPackage: true })
    expect(withOpen(onPackage, false)).toEqual({ ...onPackage, open: false })
    expect(withOpen(CLOSED_EXPORT, false)).toBe(CLOSED_EXPORT)
  })

  it('keeps the renderer and recipe while nothing reads them, as the closed dialog and the project file need', () => {
    const registry = testRegistry()
    registry.set(figureRendererAtom, 'nanite')
    registry.set(packageRecipeIdAtom, 'own:1')
    registry.set(exportOpeningAtom, openedOn('project'))
    expect(registry.get(figureRendererAtom)).toBe('nanite')
    expect(registry.get(packageRecipeIdAtom)).toBe('own:1')
    expect(registry.get(exportOpeningAtom).initialOutput).toBe('project')
  })
})
