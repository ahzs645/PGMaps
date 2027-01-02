import { useMemo, type KeyboardEvent, type Ref } from 'react'
import { EYE_LEVEL_SKY } from '@pgmaps/geo-toolkit/eye-level/react'
import { MapPointScene, type MapPointSceneProps } from '@pgmaps/geo-toolkit/map/map-layers'
import type { PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import { Map, MapScaleBar } from '@/components/ui/map'
import { MapRasterLayer, MapTerrain } from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { WAYBACK_MAX_TILE_ZOOM } from '@/lib/wayback'
import type { Basemap } from './useBasemap'

const ESSENTIALS = { statusBar: false, cameraKeys: false, saveHtml: false }
/** As low as MapLibre's camera goes. Under that the far tiles cost more than they show. */
const MAX_PITCH = 80

/** The scene on a live map, in the place of its own canvas. Only loaded once the basemap is switched on. */
export default function SceneMap({
  basemap,
  label,
  ref,
  ...scene
}: Omit<MapPointSceneProps, 'toLngLat' | 'aboveGround' | 'onError' | 'layerOrder' | 'ref'> & {
  basemap: Basemap
  label: string
  ref: Ref<PointSceneHandle>
}) {
  const { place, picture, imagery, opacity, fail } = basemap
  const tiles = useMemo(() => (imagery ? [imagery.release.tiles] : null), [imagery])
  if (!place) return null
  const provider = imagery?.capture?.provider
  const photo = tiles && {
    tiles,
    visible: picture === 'imagery',
    opacity: opacity / 100,
    attribution: 'Imagery © Esri' + (provider ? ', ' + provider : ''),
  }
  return (
    <div
      className="absolute inset-0"
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Escape' && e.target instanceof HTMLCanvasElement) scene.onPick?.(null)
      }}
    >
      <Map
        className="absolute inset-0"
        center={place.lngLat}
        zoom={17}
        pitch={60}
        maxPitch={MAX_PITCH}
        maxZoom={24}
        controls={null}
        essentials={ESSENTIALS}
        showLoadingOverlay={false}
        containerProps={{ 'aria-label': label }}
        onCreateError={() => fail('The map could not be drawn.')}
      >
        <MapTerrain id="lidar-scene" dem={MAPTERHORN_DEM} terrain sky={EYE_LEVEL_SKY} hillshadeIntensity={0.35} />
        {photo && <MapRasterLayer {...photo} maxZoom={WAYBACK_MAX_TILE_ZOOM} layerOrder={1} />}
        {photo && !!imagery?.sharp && (
          <MapRasterLayer
            {...photo}
            minZoom={WAYBACK_MAX_TILE_ZOOM + 1}
            maxZoom={imagery.sharp}
            bounds={place.beside}
            layerOrder={2}
          />
        )}
        <MapPointScene
          {...scene}
          ref={ref}
          toLngLat={place.toLngLat}
          aboveGround
          layerOrder={10}
          onError={(message) => message && fail(message)}
        />
        <MapScaleBar position="bottom-right" hideAbovePitch={70} />
      </Map>
    </div>
  )
}
