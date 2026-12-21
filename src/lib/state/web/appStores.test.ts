/**
 * The shared stores moved to the web app's registry keep their keys and formats, and every reader
 * (an unmigrated tool's `get`/`subscribe`, a component's hook) sees one value.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class MemoryStorage {
  items = new Map<string, string>()
  refuse = false
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    if (this.refuse) throw Error('QuotaExceededError')
    this.items.set(key, value)
  }
}

let storage: MemoryStorage
let storageListeners: ((event: { key: string }) => void)[]

beforeEach(() => {
  vi.resetModules()
  storage = new MemoryStorage()
  storageListeners = []
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', {
    localStorage: storage,
    addEventListener: (type: string, listener: (event: { key: string }) => void) => {
      if (type === 'storage') storageListeners.push(listener)
    },
    removeEventListener: () => {},
  })
})
afterEach(() => vi.unstubAllGlobals())

const source = JSON.parse(readFileSync('src/lib/rasterSources/sources/dynamic-world.json', 'utf8')) as {
  id: string
}

describe('shared stores in the app registry', () => {
  it('my raster sources: read from and kept under pgmaps-raster-sources, as a list of descriptors', async () => {
    storage.items.set('pgmaps-raster-sources', JSON.stringify([source, { not: 'a source' }]))
    const { myRasterSources, myRasterSourcesAtom } = await import('@/components/raster-data/myRasterSources')
    const { appRegistry } = await import('./appRegistry')
    expect(myRasterSources.get().kept.map((s) => s.id)).toEqual([source.id])
    let heard = 0
    const stop = myRasterSources.subscribe(() => (heard += 1))
    const mine = { ...myRasterSources.get().kept[0], id: 'my:test' }
    myRasterSources.keep(mine)
    expect(heard).toBe(1)
    expect(appRegistry.get(myRasterSourcesAtom).kept.map((s) => s.id)).toEqual([source.id, 'my:test'])
    expect(JSON.parse(storage.items.get('pgmaps-raster-sources')!).map((s: { id: string }) => s.id)).toEqual([
      source.id,
      'my:test',
    ])
    // Picked files last the visit and are never written.
    myRasterSources.addFiles({ ...mine, id: 'my:file' }, [])
    expect(JSON.parse(storage.items.get('pgmaps-raster-sources')!)).toHaveLength(2)
    myRasterSources.remove('my:test')
    expect(myRasterSources.get().kept.map((s) => s.id)).toEqual([source.id])
    stop()
  })

  it('saved contents: one atom a list under pgmaps.documentContents.<list>, unreadable entries kept, other tabs followed', async () => {
    const preset = { id: 'p1', name: 'Short', states: { a: 'on' } }
    storage.items.set('pgmaps.documentContents.road-report-sections', JSON.stringify([preset, 42]))
    const { savedContentsAtom } = await import('@/components/ui/use-saved-contents')
    const { appRegistry } = await import('./appRegistry')
    const atom = savedContentsAtom('road-report-sections')
    expect(savedContentsAtom('road-report-sections')).toBe(atom)
    const stop = appRegistry.subscribe(atom, () => {})
    expect(appRegistry.get(atom).state.saved.map((s) => s.id)).toEqual(['p1'])
    expect(appRegistry.get(atom).state.unreadable.map((u) => u.index)).toEqual([1])

    const other = { id: 'p2', name: 'Long', states: { a: 'off' } }
    storage.items.set('pgmaps.documentContents.road-report-sections', JSON.stringify([preset, other]))
    for (const listener of storageListeners) listener({ key: 'pgmaps.documentContents.road-report-sections' })
    expect(appRegistry.get(atom).state.saved.map((s) => s.id)).toEqual(['p1', 'p2'])

    storage.refuse = true
    appRegistry.set(atom, [preset])
    expect(appRegistry.get(atom).state.saved.map((s) => s.id)).toEqual(['p1'])
    expect(appRegistry.get(atom).state.writeError).toMatch(/did not keep your presets/)
    stop()
  })

  it('the copied look: one value every tool pastes, an empty look clearing it', async () => {
    const { copySymbolStyle, copiedSymbolStyleAtom } = await import('@/components/ui/copied-symbol-style')
    const { appRegistry } = await import('./appRegistry')
    copySymbolStyle({ color: '#336699' })
    expect(appRegistry.get(copiedSymbolStyleAtom)).toEqual({ color: '#336699' })
    copySymbolStyle({})
    expect(appRegistry.get(copiedSymbolStyleAtom)).toBeNull()
  })
})
