// Run with node --import tsx. Use the same parsed VRI polygons as the original fixed scene.
import { readFileSync, writeFileSync } from 'node:fs'
import type { VegetationResult } from '../../src/pages/dev-forestry/bcVegetationInventory'
import { clusterPhotoTrees } from '../../src/pages/dev-forestry/sceneClusters'
import { boxedPolygonLookup } from '../../src/pages/dev-forestry/sceneCover'
import { parseScenePackage } from '../../src/pages/dev-forestry/scenePackage'

const [input, inventory, output, photo] = process.argv.slice(2)
if (!input || !inventory || !output)
  throw new Error(
    'Usage: node --import tsx scripts/forestry/cluster-photo-scene.ts scene.json inventory.json grouped.json [upright-photo.jpg]',
  )
const raw = JSON.parse(readFileSync(input, 'utf8'))
// An experimental aerial export can carry roll. Validate it separately, then use the
// upright road viewer's package checks on a copy. Keep the original camera on disk.
const roll = raw?.camera?.rollDegrees
const aerial = raw?.environment?.aerialStudy === true && Number.isFinite(roll) && Math.abs(roll) <= 180
const scene = parseScenePackage(aerial ? { ...raw, camera: { ...raw.camera, rollDegrees: 0 } } : raw)
if (scene.liveTreeTiles) throw new Error('Clustering requires a fixed tree list, not a tile stream.')
const vri: VegetationResult & { bounds: [number, number, number, number] } = JSON.parse(readFileSync(inventory, 'utf8'))
const { bounds, stands } = vri
if (
  !Array.isArray(stands) ||
  !Array.isArray(bounds) ||
  bounds.length !== 4 ||
  !bounds.every(Number.isFinite) ||
  bounds[0] >= bounds[2] ||
  bounds[1] >= bounds[3] ||
  vri.truncated
)
  throw new Error('Supply the complete parsed VRI stands and [west, south, east, north] bounds used for this export.')
const polygons = stands.filter((s) => s.treed && (s.heightMeters ?? 0) > 0).map((s) => s.geometry)
const guide = photo ? await (await import('./photo-matching/lib/autumn')).autumnGuide(photo, raw.camera) : undefined
const grouped = clusterPhotoTrees(scene, boxedPolygonLookup(polygons, bounds, 112), guide)
if (grouped === scene.trees) throw new Error('Export tree ids and stand component fields before grouping.')
let changed = 0
for (let i = 3; i < grouped.data.length; i += grouped.fields.length) {
  if (grouped.data[i] !== scene.trees.data[i]) changed++
}
if (!changed) throw new Error('No eligible mixed stands changed. Check the inventory coverage and scene source.')
writeFileSync(output, JSON.stringify({ ...raw, trees: grouped }), { flag: 'wx' })
console.log(`Grouped deciduous foliage at ${changed} of ${grouped.count} fixed sites.`)
