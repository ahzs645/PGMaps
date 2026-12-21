// What the road view's stand is grown and drawn from (`ForestOverlay.tsx`'s configuration) and the
// tree layer's look settings, apart from the component and the WebGL layer so DOM-free files can name
// them (`ForestOverlay.tsx` and `treeLayer.ts` re-export them).
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import type { InventoryStand, Thinning, TreeInstance } from './forest'
import type { TreatedStemKind } from './stand/prescribedCells'
import type { PolygonGeometry } from './visibility'

export type TreeLook = 'flat' | 'lit'

/**
 * `baked` draws each stem as a card taken from its own detailed mesh, from the side the eye stands
 * on (`impostorBake.ts`); the others are the drawn silhouettes and the solid cones.
 */
export type TreeStyle = 'billboard' | 'solid' | 'hybrid' | 'baked'

export type ForestConfiguration = {
  anchorLatitude?: number
  stands: PolygonGeometry[]
  clearings: PolygonGeometry[]
  /**
   * Ground actually cut (a block after harvest, an opening still counting):
   * carries slash and stumps, and its edge a wall of timber at distance.
   */
  openings?: PolygonGeometry[]
  thinnings?: ReadonlyArray<Thinning>
  /**
   * What stand prescriptions leave of each tree they take (`stand/prescribedCells.ts`, `treatedStems`):
   * stumps, felled trees and logs, drawn near the eye like slash. Display only.
   */
  treated?: Record<TreatedStemKind, TreeInstance[]> | null
  standHeightMeters: number
  inventory?: ReadonlyArray<InventoryStand>
  style?: TreeStyle
  /** Shading: `flat` as before, `lit` crown-volume lighting. Never changes coverage. */
  look?: TreeLook
  /**
   * Draw the stems within this many metres of the eye as detailed meshes
   * whenever the view holds still; 0 or absent never does.
   */
  detailRadiusMeters?: number
  farRadiusMeters?: number
  elevation: ElevationSource | null
}
