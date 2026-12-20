import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { unzipSync, strFromU8 } from 'fflate'
import { it, expect } from 'vitest'
import { exampleShape, examples, unpack } from './grid'
import { defaults, runInventory } from './inventory'
import { profile } from './terrain'
import { archive } from './reports'
import { fhopsFiles } from './pgmaps-fhops'
import { quesnelCrownKey, quesnelCrownUrl, quesnelReplayCentre } from './quesnelLink'

function read(name: string) {
  const filename = 'src/pages/dev-lidar/inventory/property/inputs/' + name + '.gz'
  return JSON.parse(gunzipSync(readFileSync(filename)).toString())
}

it('exports each mapped Quesnel crown once and keeps review points separate', async () => {
  const site = examples.find((e) => e.value === 'quesnel')!
  const s = unpack(read('quesnel'))
  s.echoes = read('quesnel-returns')
  s.sources.push(s.echoes!.url)
  const data = runInventory(s, exampleShape(site), read('forest'), defaults)
  const route = profile(s, null, [], 6)
  const output = unzipSync(new Uint8Array(await archive(data, route, [], 'fine').arrayBuffer()))
  const json = (key: string) => JSON.parse(strFromU8(output[key]))
  const metadata = json('fhops/inventory.meta.json')
  const peaks = data.cells.flatMap((c) => c.trees)
  expect(peaks).toHaveLength(1821)
  expect(metadata).toMatchObject({
    tree_count: peaks.length,
    review_status: 'not_reviewed',
    crs: 'EPSG:3005',
    block_ids: ['Q-All'],
  })
  const rows = strFromU8(output['fhops/inventory.csv']).trim().split('\n').slice(1)
  const ids = rows.map((row) => row.split(',')[0])
  expect(ids).toHaveLength(peaks.length)
  expect(new Set(ids).size).toEqual(peaks.length)
  const provenance = json('fhops/provenance.json')
  expect(provenance.inventory_id).toEqual(metadata.inventory_id)
  expect(provenance.trees.map((t: { tree_id: string }) => t.tree_id)).toEqual(ids)
  expect(provenance.trees.map((t: { pg_key: string }) => t.pg_key).sort()).toEqual(peaks.map((t) => t.key).sort())
  expect(json('review.geojson').features).toHaveLength(1025)
  expect(json('treetops.geojson').features).toHaveLength(peaks.length)
  const replay = JSON.parse(readFileSync('src/pages/dev-forestry-fresh/data/trees-q.json', 'utf8'))
  expect(replay.trees).toHaveLength(103)
  const selected = new Set<string>()
  for (const { x, y, dbh_cm, height_m, species_code } of replay.trees) {
    const params = new URL(quesnelCrownUrl(x, y), 'https://example.org').searchParams
    const id = quesnelCrownKey(data.cells, params.get('crown')!)
    const tree = peaks.find((peak) => peak.key === id)!
    expect(tree).toMatchObject({ xy: [x, y], species: species_code })
    expect(tree.dbh).toBeCloseTo(dbh_cm, 6)
    expect(tree.h).toBeCloseTo(height_m, 6)
    expect(quesnelReplayCentre(data.cells, tree.key)).toBe(params.get('crown'))
    selected.add(tree.key)
  }
  expect(selected.size).toBe(103)
  expect(peaks.filter((peak) => quesnelReplayCentre(data.cells, peak.key))).toHaveLength(103)
  expect(quesnelCrownKey(data.cells, data.review.fine![0].xy.join(','))).toBeUndefined()
  expect(quesnelCrownKey(data.cells, 'invalid')).toBeUndefined()
  expect(fhopsFiles({ ...data, s: { ...s, sources: [] } })).toEqual({})
  expect(fhopsFiles({ ...data, s: { ...s, estimated: true } })).toEqual({})
  expect(fhopsFiles({ ...data, shape: data.cells[0].shape })).toEqual({})
  expect(fhopsFiles({ ...data, settings: { ...defaults, species: 'SX' } })).toEqual({})
  const duplicate = { ...data, cells: [...data.cells, ...data.cells] }
  expect(() => fhopsFiles(duplicate)).toThrow(/Duplicate tree/)
}, 30000)
