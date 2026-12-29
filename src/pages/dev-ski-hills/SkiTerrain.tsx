import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapLegendSection } from '@/components/ui/map-panels'
import { MapTerrainAnalysis, TerrainAnalysisLegend } from '@/components/ui/map-terrain-analysis'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { shadeInstant, type MapOptions, type TerrainAnalysisKind } from '@/lib/mapOptions/mapOptions'
import { pageDem } from '@/lib/offlinePacks/web/pageDem'
import { SKI_TERRAIN_BELOW } from './SkiMapLayers'
import { skiTerrainFilter, showsHillBand, type TerrainBand } from './terrainOptions'

/** Mapterhorn's DEM, or a downloaded area's when the page opened offline (docs/offline-packs.md, The web). */
const SKI_ANALYSIS_DEM = pageDem(MAPTERHORN_DEM)

/**
 * The moment a chosen time of day draws, on today's date; `null` while it follows the present, so the
 * layer keeps its own steps of "now". Kept while the minutes and the day are the same, so the layer's
 * tiles are not asked for again on every render.
 */
export function useShadeTime(minutes: number | null): number | null {
  const today = new Date()
  // The local calendar day as one number (20261218), so the memo compares it by value.
  const day = today.getFullYear() * 10_000 + (today.getMonth() + 1) * 100 + today.getDate()
  return useMemo(() => {
    if (minutes === null) return null
    const midnight = new Date(Math.floor(day / 10_000), (Math.floor(day / 100) % 100) - 1, day % 100)
    return shadeInstant({ shadeMinutes: minutes }, midnight).getTime()
  }, [minutes, day])
}

/** Whether the map has a layer yet: MapLibre adds nothing before a layer that is not there. */
function useLayerPresent(id: string) {
  const { map, isLoaded } = useMap()
  const [present, setPresent] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded) return
    // Not `getStyle()`, which copies the whole style on every change.
    const check = () => {
      try {
        setPresent(!!map.getLayer(id))
      } catch {
        setPresent(false)
      }
    }
    check()
    map.on('styledata', check)
    return () => {
      map.off('styledata', check)
    }
  }, [map, isLoaded, id])
  return present
}

/**
 * The terrain analysis the map's options choose (`docs/ski-hills.md`, Terrain layers), computed from
 * Mapterhorn's DEM and laid under the hill's lines (`SKI_TERRAIN_BELOW`). Mounted only while a kind is
 * chosen, so a map that never asks for one starts no worker.
 */
export function SkiTerrainAnalysis({ options }: { options: MapOptions }) {
  const placed = useLayerPresent(SKI_TERRAIN_BELOW)
  const shadeTime = useShadeTime(options.shadeMinutes)
  const kind = options.terrainAnalysis
  if (!kind || !placed) return null
  return (
    <MapTerrainAnalysis
      dem={SKI_ANALYSIS_DEM}
      kind={kind}
      filter={skiTerrainFilter(options)}
      shadeTime={shadeTime}
      opacity={options.terrainOpacity}
      beforeId={SKI_TERRAIN_BELOW}
    />
  )
}

/** The terrain analysis's key, for the map's legend. */
export function SkiTerrainLegend({
  options,
  kind,
  label,
  band,
}: {
  options: MapOptions
  kind: TerrainAnalysisKind
  label: string
  band: TerrainBand | null
}) {
  const usesBand = kind === 'elevation' || kind === 'custom'
  return (
    <MapLegendSection
      title={label}
      description={usesBand && band && showsHillBand(options, band) ? `The hill’s band: ${band.label}` : undefined}
    >
      <TerrainAnalysisLegend
        kind={kind}
        filter={skiTerrainFilter(options)}
        // Its squares and labels under those of the groups above (`LegendColumnSwatch`); a height ramp has the full width.
        className={kind === 'elevation' ? undefined : 'pl-[5px] [&>div>div]:gap-[13px]'}
      />
    </MapLegendSection>
  )
}
