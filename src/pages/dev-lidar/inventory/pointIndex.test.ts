import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { readCore } from './pointCodec'
import { describe, it, expect } from 'vitest'
import type { InventoryData, InventoryTree } from './types'
import { assignedPoints, bestOverlaps } from './pointIndex'
import { checkInventoryData } from './summary'

const base: InventoryData = JSON.parse(readFileSync(new URL('./inventory.generated.json', import.meta.url), 'utf8'))
const sample = base.crowns.features[0]
const p = sample.properties

describe('candidate identity', () => {
  it('rejects a wrong method, local label, core, run or duplicated ID', () => {
    for (const patch of [
      { id: 'different:' + p.local_id },
      { label: p.label + 1 },
      { local_id: 'sat:7-25:0' },
      { chunk: '999' },
      { method: 'forainet' },
    ]) {
      const changed = { ...sample, properties: { ...p, ...patch } }
      expect(() => checkInventoryData({ ...base, crowns: { ...base.crowns, features: [changed] } })).toThrow(/identity/)
    }
    expect(() => checkInventoryData({ ...base, crowns: { ...base.crowns, features: [sample, sample] } })).toThrow(
      /identity/,
    )
  })
  it('keeps inclusive boundaries, holes, multipart crowns and input order', () => {
    const ring = (x: number, n: number) => [
      [x, x],
      [x + n, x],
      [x + n, x + n],
      [x, x + n],
      [x, x],
    ]
    const tree: InventoryTree = {
      ...sample,
      properties: { ...p, method: 'foresttools-base' },
      geometry: { type: 'MultiPolygon', coordinates: [[ring(0, 4), ring(1, 2)], [ring(6, 1)]] },
    }
    const core = {
      chunk: p.chunk,
      source_sha256: base.source_sha256,
      run_id: base.run_id,
      points: [
        [7, 7, 0, 2, 9],
        [0, 2, 0, 1.99, 8],
        [0, 0, 0, 2, 7],
        [2, 2, 0, 9, 5],
        [4, 4, 0, 5, 2],
        [5, 5, 0, 9, 3],
        [1, 2, 0, 2, 1],
      ],
    }
    expect(assignedPoints(core, tree).map((r) => r[4])).toEqual([9, 7, 2, 1])
    expect(assignedPoints({ ...core, points: [] }, tree)).toEqual([])
    expect(() => assignedPoints({ ...core, chunk: 'wrong' }, tree)).toThrow(/another point core/)
    expect(() => assignedPoints({ ...core, run_id: 'wrong' }, tree)).toThrow(/another point core/)
  })
  it('finds counterparts by shared canopy returns, keeping label zero and avoiding forced matches', () => {
    const core = {
      chunk: p.chunk,
      source_sha256: base.source_sha256,
      run_id: base.run_id,
      points: [
        [0, 0, 0, 1, 0, 0, 0],
        [0, 0, 0, 4, 1, 0, 0],
        [0, 0, 0, 4, 2, 0, 3],
        [0, 0, 0, 4, 3, 1, 4],
      ],
    }
    const peer = (label: number) => ({ ...sample, properties: { ...p, method: 'forainet', label } })
    expect(bestOverlaps(core, sample, [peer(4)])).toEqual([])
    expect(bestOverlaps(core, sample, [peer(0), peer(3), peer(4)])).toMatchObject([
      { peer: { label: 3 }, iou: 0.5, shared: 1, groups: 2 },
    ])
    expect(bestOverlaps(core, sample, [peer(0)])[0].peer.label).toBe(0)
  })
  it('recovers the audited matches for the 7-25 example from unthinned point rows', async () => {
    const bytes = readFileSync(new URL('./points/7-25.grid', import.meta.url))
    const core = await readCore(new Response(new Uint8Array(bytes)), false)
    const grids = ['crowns', 'refined'].flatMap(
      (name) =>
        JSON.parse(gunzipSync(readFileSync(new URL('../regional/data/' + name + '.grid', import.meta.url))).toString())
          .features as InventoryTree[],
    )
    const selected = grids.find((t) => t.properties.local_id === 'faib-watershed:7-25:52')!
    const matches = bestOverlaps(core, selected, [...base.crowns.features, ...grids])
    expect(matches).toHaveLength(12)
    expect(matches[0]).toMatchObject({ peer: { method: 'pg-conservative', label: 52 }, shared: 3370 })
    expect(matches.find((m) => m.peer.method === 'foresttools-base')).toMatchObject({
      peer: { label: 82 },
      shared: 1067,
    })
    expect(matches.find((m) => m.peer.method === 'sat')).toMatchObject({ peer: { label: 100 }, shared: 953, groups: 2 })
  })
})
