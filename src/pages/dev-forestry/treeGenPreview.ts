/**
 * The stand as the roadside demo's TreeGen preview draws it (View options, Trees, *Preview TreeGen forest*). The same
 * trees, each named a regional model, with a scenario's deaths laid over. Shrubs keep the road view's own drawing.
 * The assessment never sees the preview. DOM-free and network-free.
 */
import { deadStem, simulateStand, type ForestScenario } from '@/lib/forestry/forestSimulation'
import type { TreeInstance } from './forest'
import { roadsideObservations } from './roadsideObservations'

export function previewStems(trees: TreeInstance[], scenario?: ForestScenario) {
  const stems: TreeInstance[] = []
  const shrubs: TreeInstance[] = []
  for (const tree of trees) {
    // Tall shrub cover shares aspen's species code but has its own form and no regional tree model.
    if (tree.form === 'shrub') {
      shrubs.push(tree)
      continue
    }
    // Cottonwood has no regional mesh: the broadleaf proxy stands in for it here only.
    const drawing = tree.inventoryModel ?? (tree.species === 'cottonwood' ? 'aspen' : tree.species)
    // The models keep their own colours, so the cards they fade into do too.
    const stem = { ...tree, drawing, tint: undefined, lift: undefined }
    // What a fire killed stands as a snag, as what the scenario kills does.
    stems.push(tree.state === 'dead' ? deadStem(stem) : stem)
  }
  return { trees: simulateStand(stems, scenario, roadsideObservations), shrubs }
}
