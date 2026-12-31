import { SatelliteImagery, TopoImagery } from '@/components/ui/map-satellite-imagery'
import { MapSketchDraft } from '@/components/ui/map-sketch'
import type { Point } from './examples'

export type Base = 'map' | 'topo' | 'satellite'

export function AreaImagery({ base }: { base: Base }) {
  return (
    <>
      <SatelliteImagery visible={base === 'satellite'} beforeId="area-imagery-anchor" />
      <TopoImagery visible={base === 'topo'} layerOrder={0} />
    </>
  )
}

export function AreaSketch(props: {
  points: Point[]
  onAdd: (point: Point) => void
  onFinish: () => void
  onRemoveLast: () => void
}) {
  return <MapSketchDraft shape="polygon" color="#076487" {...props} />
}
