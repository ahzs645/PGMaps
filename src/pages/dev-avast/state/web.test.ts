import { describe, expect, it, vi } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import type { InputEntry } from '../inputEntries'

const reads: string[] = []
let fail = false
vi.mock('../gdal', () => ({
  readLayer: async (_all: unknown, dataset: { id: string }, layer: string) => {
    reads.push(`${dataset.id}:${layer}`)
    if (fail) throw Error('GDAL could not open it.')
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 1,
          properties: { BLOCK: 'B1', OTHER: 'X1' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [100, 0],
                [100, 100],
                [0, 100],
                [0, 0],
              ],
            ],
          },
        },
      ],
    }
  },
  detectDatasets: () => [],
  expandZips: async () => [],
  listLayers: async () => [],
}))

const { avastEntriesAtom, candidatesAtom } = await import('./web')

const entry = (id: string, role: InputEntry['role'], idField = 'BLOCK'): InputEntry => ({
  dataset: { id, label: id, kind: 'gdb', relativePath: id, files: [] },
  role,
  status: 'ready',
  layers: [],
  layer: 'Blocks',
  candidateFields: { idField, operatingAreaField: null, areaField: null, sourceTypeField: null },
  densityFields: { densityField: 'CMM_m3ha', slopeField: null, operatingAreaField: null },
})

describe('the candidate read', () => {
  it('reads each candidate layer once, re-maps on a field change and ignores other inputs', async () => {
    reads.length = 0
    fail = false
    const registry = testRegistry()
    const release = registry.mount(candidatesAtom)
    expect((await settled(registry, candidatesAtom))._tag).toBe('Success')
    expect(reads).toEqual([])

    registry.set(avastEntriesAtom, [entry('c1', 'candidates')])
    const first = await settled(registry, candidatesAtom)
    expect(first._tag === 'Success' && first.value.candidates.map((c) => c.id)).toEqual(['B1'])
    expect(reads).toEqual(['c1:Blocks'])

    // Another input that is not a candidate layer starts no read.
    registry.set(avastEntriesAtom, [entry('c1', 'candidates'), entry('a1', 'avast')])
    expect(registry.get(candidatesAtom)).toBe(first)

    // A field choice re-maps the layer already read.
    registry.set(avastEntriesAtom, [entry('c1', 'candidates', 'OTHER')])
    const remapped = await settled(registry, candidatesAtom)
    expect(remapped._tag === 'Success' && remapped.value.candidates.map((c) => c.id)).toEqual(['X1'])
    expect(reads).toEqual(['c1:Blocks'])
    release()
  })

  it('a read that fails is an error, and read again next time', async () => {
    reads.length = 0
    fail = true
    const registry = testRegistry()
    const release = registry.mount(candidatesAtom)
    registry.set(avastEntriesAtom, [entry('c1', 'candidates')])
    expect((await settled(registry, candidatesAtom))._tag).toBe('Failure')
    fail = false
    registry.set(avastEntriesAtom, [entry('c1', 'candidates', 'OTHER')])
    expect((await settled(registry, candidatesAtom))._tag).toBe('Success')
    expect(reads).toEqual(['c1:Blocks', 'c1:Blocks'])
    release()
  })
})
