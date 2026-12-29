/**
 * The stand as the roadside demo's TreeGen preview draws it (View options, Trees, *Preview TreeGen forest*). The same
 * stems, each named a regional model, with a scenario's deaths laid over. The assessment never sees them. DOM-free and
 * network-free.
 */
import { deadStem, simulateStand, type ForestScenario } from '@/lib/forestry/forestSimulation'
import type { TreeInstance } from './forest'
import { roadsideObservations } from './roadsideObservations'

export function previewStems(trees: TreeInstance[], scenario?: ForestScenario): TreeInstance[] {
  const stems = trees.map((tree) => {
    // Cottonwood has no regional mesh: the broadleaf proxy stands in for it here only.
    const drawing = tree.inventoryModel ?? (tree.species === 'cottonwood' ? 'aspen' : tree.species)
    // The models keep their own colours, so the cards they fade into do too.
    const stem = { ...tree, drawing, tint: undefined, lift: undefined }
    // What a fire killed stands as a snag, as what the scenario kills does.
    return tree.state === 'dead' ? deadStem(stem) : stem
  })
  return simulateStand(stems, scenario, roadsideObservations)
}
