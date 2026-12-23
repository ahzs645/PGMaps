import { useCallback, useEffect, useState } from 'react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { useMap, type MapLayersOverlay } from '@/components/ui/map'
import { MapRasterLayer, MapTerrain } from '@/components/ui/map-layers'
import {
  GroundElevationChoice,
  GroundElevationDialog,
  GroundWatch,
  type GroundView,
} from '@/components/ui/map-ground-elevation'
import { GroundExportDialog } from '@/components/ui/map-ground-export'
import {
  GROUND_CONTOUR_LINES,
  GroundContours,
  NRCAN_CREDIT,
  sourceOfLayer,
  useJoinedShade,
  useGroundRedraw,
} from '@/components/ui/map-ground-layers'
import { useReliefPlace } from '@/components/ui/map-regional-relief'
import { TERRAIN_ATTRIBUTION } from '@/lib/forestry/terrain/terrain'
import { groundTileUrl, registerGroundTiles } from '@/lib/groundElevation/groundTiles'
import { GROUND_MAX_ZOOM } from '@/lib/groundElevation/groundTile'
import {
  FOREST_SLOPE_CLASSES,
  NO_GROUND,
  parseGround,
  serializeGround,
  type GroundOverlay,
  type GroundShown,
} from '@/lib/mapGroundOverlays'
import { basemapReliefBeforeId, keepReliefOverImagery } from '@/lib/mapReliefPlace'

const RELIEF = 'ground-relief'
const SLOPE = 'ground-slope'
const LIDAR = 'ground-lidar'
const CREDIT = `${TERRAIN_ATTRIBUTION} · ${NRCAN_CREDIT}`
const DEM = {
  tiles: [groundTileUrl('heights')],
  encoding: 'terrarium' as const,
  // 256 cells over twice the pixels: a quarter of the downloads, and still a few metres a cell.
  tileSize: 512,
  maxZoom: GROUND_MAX_ZOOM,
  attribution: CREDIT,
}

const Swatch = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <span className="flex items-center gap-1">
    <span className="size-2 rounded-sm" style={{ background: color }} />
    {children}
  </span>
)
/** Where LiDAR is has its place in the elevation window. */
const LABELS: Record<Exclude<GroundOverlay, 'lidar'>, { label: string; description?: React.ReactNode }> = {
  relief: { label: 'Hillshade' },
  contours: { label: 'Contours' },
  slope: {
    label: 'Slope',
    description: (
      <span className="flex flex-wrap gap-x-2">
        {FOREST_SLOPE_CLASSES.map(({ label, color }) => (
          <Swatch key={label} color={color}>
            {label}
          </Swatch>
        ))}
      </span>
    ),
  },
}

/**
 * Hillshade, contours, slope and where LiDAR is, for a map's Basemap button, kept in this browser
 * under `storageKey`. Give `overlays` and `choice` to `MapBasemapControl` and `drawn` to
 * `GroundOverlays`.
 */
export function useGroundOverlays(storageKey: string) {
  const [shown, setShown] = useState<GroundShown>(() => {
    try {
      return parseGround(localStorage.getItem(storageKey))
    } catch {
      return NO_GROUND
    }
  })
  const [view, setView] = useState<GroundView | null>(null)
  const [open, setOpen] = useState<'settings' | 'export' | null>(null)
  const set = useCallback(
    (id: GroundOverlay, on: boolean) => {
      const next = { ...shown, [id]: on }
      setShown(next)
      try {
        localStorage.setItem(storageKey, serializeGround(next))
      } catch {
        /* The choice still holds for this session. */
      }
    },
    [shown, storageKey],
  )
  const overlays: MapLayersOverlay[] = (Object.keys(LABELS) as (keyof typeof LABELS)[]).map((id) => ({
    id,
    ...LABELS[id],
    checked: shown[id],
    onCheckedChange: (on) => set(id, on),
  }))
  const any = Object.values(shown).some(Boolean)
  return {
    overlays,
    choice: any ? (
      <GroundElevationChoice
        view={view}
        contours={shown.contours}
        onOpen={() => setOpen('settings')}
        onExport={() => setOpen('export')}
      />
    ) : null,
    drawn: {
      shown,
      onView: setView,
      dialog:
        open === 'export' && view ? (
          <GroundExportDialog view={view} onClose={() => setOpen(null)} />
        ) : open === 'settings' ? (
          <GroundElevationDialog
            view={view}
            lidarShown={shown.lidar}
            onLidarShown={(on) => set('lidar', on)}
            onClose={() => setOpen(null)}
          />
        ) : null,
    },
  }
}

function Relief({ imagery }: { imagery: boolean }) {
  const { map } = useMap()
  const beforeId = map ? basemapReliefBeforeId(map, imagery) : undefined
  useReliefPlace(map, `${RELIEF}-hillshade`, beforeId)
  useGroundRedraw(sourceOfLayer(`${RELIEF}-hillshade`))
  useJoinedShade(sourceOfLayer(`${RELIEF}-hillshade`))
  return <MapTerrain id={RELIEF} dem={DEM} reliefOnly beforeId={beforeId} hillshadeIntensity={imagery ? 0.3 : 0.45} />
}

function Tint({ id, kind, opacity }: { id: string; kind: 'slope' | 'coverage'; opacity: number }) {
  useGroundRedraw(sourceOfLayer(id))
  return (
    <MapRasterLayer
      id={id}
      tiles={[groundTileUrl(kind)]}
      tileSize={512}
      minZoom={kind === 'slope' ? 9 : 6}
      maxZoom={GROUND_MAX_ZOOM}
      opacity={opacity}
      resampling={kind === 'slope' ? 'linear' : 'nearest'}
      attribution={kind === 'slope' ? CREDIT : NRCAN_CREDIT}
    />
  )
}

/**
 * Draws what `useGroundOverlays` has on, all from the finest ground there is in each place
 * (`src/lib/groundElevation/`): the shading lowest, then where LiDAR is, the slope and the contours,
 * under the labels and everything the page draws. Imagery is added after them and would cover them,
 * so each style change puts them back.
 */
export function GroundOverlays({
  shown,
  onView,
  dialog,
  imagery,
}: ReturnType<typeof useGroundOverlays>['drawn'] & { imagery: boolean }) {
  const { map, isLoaded } = useMap()
  const { resolvedTheme } = useTheme()
  const any = Object.values(shown).some(Boolean)
  useEffect(() => {
    if (!map || !isLoaded || !any) return
    const ids = [
      // On the plain map the shading has a place of its own, under the water.
      ...(imagery ? [`${RELIEF}-hillshade`] : []),
      LIDAR,
      SLOPE,
      ...GROUND_CONTOUR_LINES,
    ]
    const keep = () => {
      if (map.getStyle()) keepReliefOverImagery(map, ids)
    }
    keep()
    map.on('styledata', keep)
    return () => {
      map.off('styledata', keep)
    }
  }, [map, isLoaded, any, imagery])
  if (!any || !isLoaded) return null
  // Before any layer asks for its first tile.
  registerGroundTiles()
  return (
    <>
      <GroundWatch onView={onView} />
      {shown.relief && <Relief imagery={imagery} />}
      {shown.lidar && <Tint id={LIDAR} kind="coverage" opacity={0.18} />}
      {shown.slope && <Tint id={SLOPE} kind="slope" opacity={0.55} />}
      {shown.contours && <GroundContours dark={resolvedTheme === 'dark'} imagery={imagery} />}
      {dialog}
    </>
  )
}
