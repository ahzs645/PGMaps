import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { basemapAtom, terrain3dAtom } from './frame'

describe('the LiDAR frame atoms', () => {
  it('start where a missing frame left the maps: the map basemap, terrain off', () => {
    const registry = testRegistry()
    expect(registry.get(basemapAtom)).toBe('map')
    expect(registry.get(terrain3dAtom)).toBe(false)
  })

  it('keep a choice with nobody reading it, and only in their own registry', async () => {
    const workspace = testRegistry()
    const other = testRegistry()
    workspace.set(basemapAtom, 'satellite')
    workspace.set(terrain3dAtom, true)
    // Longer than the idle time a writable atom without keepAlive would last.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(workspace.get(basemapAtom)).toBe('satellite')
    expect(workspace.get(terrain3dAtom)).toBe(true)
    expect(other.get(basemapAtom)).toBe('map')
  })
})
