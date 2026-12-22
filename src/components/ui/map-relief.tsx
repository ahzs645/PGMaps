// Relief views (sky view, openness, local relief, the combined view and the rest) computed in the
// browser from DEM tiles. The layer, its legend and its maths are the toolkit's (`MapRelief`,
// `terrain/relief`); PGMaps reads Mapterhorn's DEM unless told otherwise.
import { MapRelief as ToolkitMapRelief, type MapReliefProps } from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'

export { ReliefLegend, DEFAULT_RELIEF_MIN_ZOOM, type ReliefLegendProps } from '@/components/ui/map-layers'

export type ReliefLayerProps = Omit<MapReliefProps, 'dem'> & {
  /** Default Mapterhorn's Terrarium tiles (`MAPTERHORN_DEM`). */
  dem?: MapReliefProps['dem']
}

/** `MapRelief` on Mapterhorn's DEM: render inside a `<Map>`. */
export function MapRelief({ dem = MAPTERHORN_DEM, ...props }: ReliefLayerProps) {
  return <ToolkitMapRelief dem={dem} {...props} />
}
