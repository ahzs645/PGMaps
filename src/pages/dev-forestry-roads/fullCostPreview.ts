// The complete-cost dialog's preview type, apart from `FullCostPlanningDialog.tsx` so DOM-free files can name it without
// reaching the component (which re-exports it).
import type { Alignment } from './types'

export type FullCostPreview = {
  alignment: Alignment
  overlay: GeoJSON.FeatureCollection
  totalCost: number | null
  status: 'feasible' | 'infeasible' | 'unpriced'
}
