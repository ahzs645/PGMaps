import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { decodePointColumns } from '../pointCodec'
import { assignedPoints } from '../pointIndex'
import type { InventoryData } from '../types'
import { scanCore, type Fits } from './scan'
import { scanLas } from './las'

const data: InventoryData = JSON.parse(readFileSync(new URL('../inventory.generated.json', import.meta.url), 'utf8'))
it('replays seven original cores and keeps footprint and predicted-stem support separate', () => {
  const results: Fits = {}
  let n = 0
  for (const f of data.support.features) {
    const chunk = f.properties?.id
    const raw = new Uint8Array(gunzipSync(readFileSync('src/pages/dev-lidar/inventory/points/' + chunk + '.grid')))
    const core = decodePointColumns(raw.buffer)
    n += core.points.length
    const scope = { run_id: data.run_id, source_sha256: data.source_sha256, trees: data.crowns.features }
    expect(() => scanCore(core, { ...scope, source_sha256: 'other' })).toThrow('different inventory')
    Object.assign(results, scanCore(core, scope))
    if (chunk === '7-25') {
      const tree = scope.trees.find((t) => t.properties.local_id === 'foresttools-base:7-25:55')!
      const original = assignedPoints(core, tree)
      const lower = assignedPoints(core, tree, true)
      expect(original.every((p) => p[3] >= 2)).toBe(true)
      expect(lower.length).toBeGreaterThan(original.length)
      expect(results[tree.properties.id]).toMatchObject({
        membership: 'Crown footprint',
        dbh: null,
        nearBreast: lower.filter((p) => p[3] >= 1.15 && p[3] <= 1.45).length,
      })
    }
  }
  expect(n).toBe(607489)
  const fits = Object.values(results)
  expect(fits).toHaveLength(data.crowns.features.length)
  const predicted = fits.filter((f) => f.membership === 'Predicted stem')
  expect(predicted).toHaveLength(407)
  expect([0, 1, 2].map((n) => predicted.filter((f) => f.nearBreast === n).length)).toEqual([398, 8, 1])
  expect(fits.every((f) => f.dbh === null && f.lean === null && f.sweep === null && f.curvature === null)).toBe(true)
}, 30000)

// LAS 1.2 format 0. The class and withheld bits are inside the classification byte.
function isolatedLas(n: number, flag: number) {
  const bytes = new Uint8Array(227 + n * 20)
  const v = new DataView(bytes.buffer)
  bytes.set([76, 65, 83, 70])
  bytes.set([1, 2], 24)
  v.setUint16(94, 227, true)
  v.setUint32(96, 227, true)
  v.setUint16(105, 20, true)
  v.setUint32(107, n, true)
  for (const offset of [131, 139, 147]) v.setFloat64(offset, 0.0001, true)
  v.setFloat64(179, 0.15, true)
  v.setFloat64(187, -0.15, true)
  v.setFloat64(195, 0.15, true)
  v.setFloat64(203, -0.15, true)
  v.setFloat64(211, 1.5, true)
  v.setFloat64(219, 1, true)
  for (let i = 0; i < n; i++) {
    const at = 227 + 20 * i,
      angle = (2 * Math.PI * i) / 32
    v.setInt32(at, Math.round(1500 * Math.cos(angle)), true)
    v.setInt32(at + 4, Math.round(1500 * Math.sin(angle)), true)
    v.setInt32(at + 8, [10000, 13000, 15000][Math.floor(i / 32)], true)
    bytes[at + 15] = flag
  }
  return new File([bytes], 'stem.las')
}
it('decodes unthinned LAS and ignores withheld, noise and LAS ground, including source class 2', async () => {
  const noDecoder = async () => {
    throw Error('Unexpected LAZ decoder request')
  }
  const fit = await scanLas(isolatedLas(96, 1), noDecoder)
  expect(fit.nearBreast).toBe(32)
  expect(fit.dbh).toBeCloseTo(30, 1)
  expect(fit.lean).toBeNull()
  for (const flag of [128, 2, 7, 18])
    await expect(scanLas(isolatedLas(96, flag), noDecoder)).rejects.toThrow('No eligible')
  await expect(scanLas(new File([isolatedLas(96, 0).slice(0, 600)], 'broken.las'), noDecoder)).rejects.toThrow(
    'Truncated',
  )
})
