/** Re-run both PGMaps inventory workflows. Writes derived results to a new directory only.
 *   npx tsx scripts/lidar/check_stems.ts /path/to/new-directory
 */
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { withExperimental, supportedInventory } from '../../src/pages/dev-lidar/inventory/experimental'
import { withRefinement } from '../../src/pages/dev-lidar/inventory/refinement'
import { withStructure } from '../../src/pages/dev-lidar/inventory/structure'
import {
  checkInventoryData,
  inventoryRows,
  inventoryExport,
  inventoryCsv,
  summarizeInventory,
} from '../../src/pages/dev-lidar/inventory/summary'
import { readCore } from '../../src/pages/dev-lidar/inventory/pointCodec'
import { scanCore, type Fits } from '../../src/pages/dev-lidar/inventory/stems/scan'
import { stemCounts, stemDefinition, type StemAssessment } from '../../src/pages/dev-lidar/inventory/stems/assessment'
import { DEFAULT_RULES, type InventoryData } from '../../src/pages/dev-lidar/inventory/types'
import { defaults, runInventory } from '../../src/pages/dev-lidar/inventory/property/inventory'
import { examples, exampleShape, unpack } from '../../src/pages/dev-lidar/inventory/property/grid'
import { treeRow } from '../../src/pages/dev-lidar/inventory/property/reports'
import { albersToLngLat } from '../../src/lib/geo/bcAlbers'

const output = process.argv[2]
if (!output) throw Error('Give a new output directory for the stem checks.')
mkdirSync(output)
const path = 'src/pages/dev-lidar/inventory'
const json = (name: string, value: unknown) => writeFileSync(join(output, name), JSON.stringify(value))
const compressed = (name: string) => JSON.parse(gunzipSync(readFileSync(join(path, name))).toString())
const extra = (id: string) => compressed('../regional/data/' + id + '.grid')
const input = (id: string) => compressed('property/inputs/' + id + '.gz')
function count(id: string, stems: StemAssessment[]) {
  const stats = stemCounts(stems)
  return {
    id,
    candidates: stems.length,
    globalEligible: stems.filter((s) => s.globalHD !== null).length,
    globalTriggers: stems.filter((s) => s.globalHD !== null && s.globalHD >= 100).length,
    ...stats,
    median: stats.median === null ? null : Number(stats.median.toFixed(3)),
    heightOnlyOnPairs: stems.filter((s) => s.delta !== null && s.heightHD !== null && s.heightHD >= 100).length,
    both: stems.filter((s) => s.change === 'both').length,
    added: stems.filter((s) => s.change === 'added').length,
    removed: stems.filter((s) => s.change === 'removed').length,
    nearBreast: stems.filter((s) => s.fit?.nearBreast).length,
    checked: stems.filter((s) => s.fit).length,
  }
}

async function main() {
  const base: InventoryData = JSON.parse(readFileSync(join(path, 'inventory.generated.json'), 'utf8'))
  const data = withStructure(
    withRefinement(withExperimental(base, extra('crowns')), extra('refined')),
    extra('structure'),
  )
  checkInventoryData(data)
  const seen = new Set<number>(),
    fits: Fits = {}
  const { run_id, source_sha256 } = data
  for (const f of data.support.features) {
    const chunk = f.properties?.id
    const core = await readCore(
      new Response(new Uint8Array(readFileSync(join(path, 'points', chunk + '.grid')))),
      false,
    )
    assert.equal(core.chunk, chunk)
    assert.equal(core.points.length, f.properties?.returns)
    for (const p of core.points) {
      assert(!seen.has(p[4]), 'Duplicate original return')
      seen.add(p[4])
    }
    Object.assign(fits, scanCore(core, { run_id, source_sha256, trees: data.crowns.features }))
  }
  const stats: ReturnType<typeof count>[] = []
  const rows = data.methods.flatMap((m) => {
    const scope = supportedInventory(data, m.id)
    const before = inventoryRows(scope, m.id, DEFAULT_RULES, {}, null)
    const results = inventoryRows(scope, m.id, DEFAULT_RULES, {}, null, fits)
    const totals = summarizeInventory(results, scope, null, DEFAULT_RULES)
    assert.deepEqual(totals, summarizeInventory(before, scope, null, DEFAULT_RULES))
    assert.deepEqual(
      results.map((r) => [r.tree.properties.id, r.dbh, r.total, r.merchant]),
      before.map((r) => [r.tree.properties.id, r.dbh, r.total, r.merchant]),
    )
    stats.push(
      count(
        m.id,
        results.map((r) => r.stem),
      ),
    )
    json(m.id + '.geojson', inventoryExport(scope, results, DEFAULT_RULES, null))
    return results
  })
  writeFileSync(join(output, 'candidates.csv'), inventoryCsv(rows))
  const reference = rows.filter((r) => r.tree.properties.method === 'foresttools-base')
  const changed = reference.filter((r) => r.stem.change === 'added' || r.stem.change === 'removed')
  writeFileSync(join(output, 'changed-reference.csv'), inventoryCsv(changed))
  const byCore = data.support.features.map((f) =>
    count(
      f.properties!.id,
      reference.filter((r) => r.tree.properties.chunk === f.properties!.id).map((r) => r.stem),
    ),
  )
  const property: (ReturnType<typeof count> & { cells: number; stands: number })[] = []
  const model = input('forest')
  for (const sample of examples) {
    const s = unpack(input(sample.value))
    s.echoes = input(sample.value + '-returns')
    const data = runInventory(s, exampleShape(sample), model, defaults)
    const trees = data.cells.flatMap((c) => c.trees)
    for (const t of trees) if (t.stem.bc !== null) assert.equal(t.stem.bc, t.dbh)
    property.push({
      ...count(
        sample.value,
        trees.map((t) => t.stem),
      ),
      cells: data.cells.length,
      stands: data.stands.length,
    })
    json(sample.value + '.geojson', {
      type: 'FeatureCollection',
      metadata: { stems: stemDefinition, sources: s.sources },
      features: trees.map((t) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: albersToLngLat(...t.xy) },
        properties: treeRow(t),
      })),
    })
  }
  const result = {
    run_id,
    source_sha256,
    uniqueOriginals: seen.size,
    candidateRows: rows.length,
    definitions: stemDefinition,
    methods: stats,
    referenceCores: byCore,
    property,
  }
  json('comparison.json', result)
  console.log(JSON.stringify(result, null, 2))
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
