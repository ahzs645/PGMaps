import { useCallback, useEffect, useState } from 'react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { useMap, type MapLayersOverlay } from '@/components/ui/map'
import { RegionalContourLayer, REGIONAL_CONTOUR_LAYERS } from '@/components/ui/map-regional-contours'
import { RegionalReliefLayer, REGIONAL_RELIEF_MAX_ZOOM } from '@/components/ui/map-regional-relief'
import { MapTerrainAnalysis } from '@/components/ui/map-terrain-analysis'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import {
  FOREST_SLOPE_CLASSES,
  NO_GROUND,
  parseGround,
  serializeGround,
  type GroundOverlay,
  type GroundShown,
} from '@/lib/mapGroundOverlays'
import { keepReliefOverImagery } from '@/lib/mapReliefPlace'

const RELIEF = 'ground-relief'
const SLOPE = 'ground-slope'
/** The slope reads the relief's own tiles, so what one has loaded the other has too, offline as well. */
const DEM = {
  tiles: [TERRARIUM_TILE_URL],
  encoding: 'terrarium' as const,
  tileSize: 256,
  maxZoom: REGIONAL_RELIEF_MAX_ZOOM,
  attribution: TERRAIN_ATTRIBUTION,
}

const LABELS: Record<GroundOverlay, { label: string; description?: React.ReactNode }> = {
  relief: { label: 'Hillshade' },
  contours: { label: 'Contours', description: 'Every 10 m zoomed in, heavier every 50 m' },
  slope: {
    label: 'Slope',
    description: (
      <span className="flex flex-wrap gap-x-2">
        {FOREST_SLOPE_CLASSES.map(({ label, color }) => (
          <span key={label} className="flex items-center gap-1">
            <span className="size-2 rounded-sm" style={{ background: color }} />
            {label}
          </span>
        ))}
      </span>
    ),
  },
}

/**
 * Hillshade, contours and slope for a map's Basemap button, kept in this browser under
 * `storageKey`. Give `overlays` to `MapBasemapControl` and `shown` to `GroundOverlays`.
 */
export function useGroundOverlays(storageKey: string) {
  const [shown, setShown] = useState<GroundShown>(() => {
    try {
      return parseGround(localStorage.getItem(storageKey))
    } catch {
      return NO_GROUND
    }
  })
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
  const overlays: MapLayersOverlay[] = (Object.keys(LABELS) as GroundOverlay[]).map((id) => ({
    id,
    ...LABELS[id],
    checked: shown[id],
    onCheckedChange: (on) => set(id, on),
  }))
  return { shown, overlays }
}

/**
 * Draws what `useGroundOverlays` has on, all from the regional elevation tiles (about 20 m across):
 * the shading lowest, then the slope, then the contours, under the labels and everything the page
 * draws. Imagery is added after them and would cover them, so each style change puts them back.
 */
export function GroundOverlays({ shown, imagery }: { shown: GroundShown; imagery: boolean }) {
  const { map, isLoaded } = useMap()
  const { resolvedTheme } = useTheme()
  const { relief, contours, slope } = shown
  const any = relief || contours || slope
  useEffect(() => {
    if (!map || !isLoaded || !any) return
    const ids = [
      // On the plain map the shading has a place of its own, under the water.
      ...(imagery ? [`${RELIEF}-hillshade`] : []),
      SLOPE,
      `${SLOPE}-handoff`,
      ...REGIONAL_CONTOUR_LAYERS,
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
  return (
    <>
      <RegionalReliefLayer id={RELIEF} visible={relief} imagery={imagery} intensity={{ plain: 0.45, imagery: 0.3 }} />
      <MapTerrainAnalysis
        id={SLOPE}
        dem={DEM}
        kind="slope"
        slopeClasses={FOREST_SLOPE_CLASSES}
        visible={slope}
        opacity={0.55}
        handoffNote={false}
      />
      <RegionalContourLayer visible={contours} dark={resolvedTheme === 'dark'} imagery={imagery} heights />
    </>
  )
}
