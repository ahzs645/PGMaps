/** The shared D8 routines use the road grid's square cell spacing by default. */
export {
  MAX_CATCHMENT_CELLS,
  MAX_CATCHMENT_BOUNDARY_EDGES,
  MAX_WATERSHEDS,
  catchmentPolygon,
  delineateCatchment,
  delineateWatersheds,
  snapPourPoint,
  upstreamMask,
  type DrainageGrid,
  type CatchmentProperties,
  type CatchmentFeature,
  type PourPoint,
  type CatchmentResult,
} from '@pgmaps/geo-toolkit/grids'
