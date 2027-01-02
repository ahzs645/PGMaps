import { Layers, Minus, Plus, RotateCcw } from 'lucide-react'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { MapMeasureControl } from '@/components/ui/map-measure'
import { MapControlGroup, MapControlItem, MapControlStack } from '@/components/ui/map-control-button'

/** The map's compass, turned by the scene's own camera. A side view along the north axis shows the letter instead. */
function Needle({ camera, north }: { camera: SceneCamera; north: boolean }) {
  const azimuth = (camera.azimuth * Math.PI) / 180
  // Project grid north into screen space. A horizontal camera may look directly along the north axis.
  const x = -Math.sin(azimuth),
    y = Math.cos(azimuth) * Math.sin((camera.elevation * Math.PI) / 180)
  if (Math.hypot(x, y) <= 0.001)
    return (
      <span aria-hidden="true" className="text-xs font-semibold">
        {north ? (Math.cos(azimuth) > 0 ? 'N' : 'S') : Math.cos(azimuth) > 0 ? '+Y' : '−Y'}
      </span>
    )
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5 workspace-desktop:size-4"
      style={{ transform: 'rotate(' + (Math.atan2(x, y) * 180) / Math.PI + 'deg)' }}
    >
      <path d="M12 2L16 12H12V2Z" className="fill-red-500" />
      <path d="M12 2L8 12H12V2Z" className="fill-red-300" />
      <path d="M12 22L16 12H12V22Z" className="fill-muted-foreground/60" />
      <path d="M12 22L8 12H12V22Z" className="fill-muted-foreground/30" />
    </svg>
  )
}

/** The buttons that every map has, for the scene's canvas and for the map it can stand on. */
export function SceneControls({
  camera,
  north,
  onNorth,
  onZoom,
  onReset,
  measuring,
  onMeasure,
  layersOpen,
  onLayers,
}: {
  camera: SceneCamera
  /** False for a file without a coordinate system, where up the screen is only +Y. */
  north: boolean
  onNorth: () => void
  onZoom: (factor: number) => void
  onReset: () => void
  measuring: boolean
  onMeasure: () => void
  layersOpen: boolean
  onLayers?: () => void
}) {
  return (
    <MapControlStack label="Scene controls" className="lidar-navigation">
      <MapControlGroup className="lidar-zoom">
        <MapControlItem label="Zoom in" onClick={() => onZoom(1.35)}>
          <Plus className="size-4" />
        </MapControlItem>
        <MapControlItem label="Zoom out" onClick={() => onZoom(1 / 1.35)}>
          <Minus className="size-4" />
        </MapControlItem>
      </MapControlGroup>
      <MapControlGroup className="lidar-zoom">
        <MapControlItem label={north ? 'Face north' : 'Face positive Y'} onClick={onNorth}>
          <Needle camera={camera} north={north} />
        </MapControlItem>
        <MapControlItem label="Reset camera" onClick={onReset}>
          <RotateCcw className="size-4" />
        </MapControlItem>
      </MapControlGroup>
      {onLayers && (
        <MapControlGroup>
          <MapControlItem
            label="Scene layers"
            title={layersOpen ? 'Hide layers' : 'Show layers'}
            expanded={layersOpen}
            onClick={onLayers}
          >
            <Layers className="size-4" />
          </MapControlItem>
        </MapControlGroup>
      )}
      <MapMeasureControl active={measuring} onToggle={onMeasure} title="Measure distance, area, height or angle" />
    </MapControlStack>
  )
}
