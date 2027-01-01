import { useMemo, useState } from 'react'
import { sampleElevationProfile } from '@pgmaps/geo-toolkit/grids'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import type { LngLat, StartDraw, Study } from '../types'
import { DisplayPanel, INITIAL_LIGHT } from './DisplayPanel'
import { useDrainage } from './FlowPanel'
import { ProfilePanel } from './ProfilePanel'
import { useSurface } from './SourcePanel'
import { TerrainLayers } from './TerrainLayers'
import { TerrainReadout } from './TerrainReadout'
import { preview, terrainImageNote } from './render'
import { INITIAL_POSITION, terrainLayer, type Mode } from './analysis'
import { maskSite } from './sources'

/** Keep expensive source reads, map layers and local controls scoped to this instance. */
export function useLandform({
  study,
  active,
  onDraw,
  drawing = false,
}: {
  study: Study
  active: boolean
  onDraw: StartDraw
  drawing?: boolean
}) {
  const { site, bounds } = study
  const { surface, sourceId, sourcePanel } = useSurface(active, bounds)
  const [mode, setMode] = useState<Mode>('elevation')
  const [position, setPosition] = useState(INITIAL_POSITION)
  const [opacity, setOpacity] = useState(87)
  const [contours, setContours] = useState(true)
  const [interval, setInterval] = useState(10)
  const [light, setLight] = useState(INITIAL_LIGHT)
  const [water, setWater] = useState<{ sourceId: symbol; siteKey: string; level: number }>()
  const [transect, setTransect] = useState<{ siteKey: string; points: LngLat[] }>()
  const [cursor, setCursor] = useState(0)
  const siteKey = JSON.stringify(site.coordinates)
  const waterLevel = water && water.sourceId === sourceId && water.siteKey === siteKey ? water.level : undefined
  const result = useMemo(() => {
    if (!active || !surface) return null
    try {
      return preview(surface, { bounds, site }, { ...light, contourInterval: interval, waterLevel })
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Unable to create a terrain preview.' }
    }
  }, [active, surface, bounds, site, light, interval, waterLevel])
  // Resolve small site holes even on a coarse source. The sampler caps long profiles at 1,200 stations.
  const available = result && 'display' in result ? result.display : undefined
  const layer = useMemo(
    () => (available && surface ? terrainLayer(available, surface, mode, position) : null),
    [available, surface, mode, position],
  )
  const drainage = useDrainage({ display: available, surface, site, siteKey, sourceId, onDraw })
  const previewStep = available?.resolutionM
  const profile = useMemo(() => {
    if (!previewStep || !surface || !transect || transect.siteKey !== siteKey) return null
    const step = Math.min(previewStep, surface.spacing ?? 2)
    return sampleElevationProfile(maskSite(surface.source, site), transect.points, step)
  }, [previewStep, site, surface, transect, siteKey])

  if (!active) return { panel: null, layers: null, imageNote: '' }
  if (!surface || !result || 'error' in result || !layer)
    return {
      panel: (
        <>
          {sourcePanel}
          {result && 'error' in result && (
            <SidebarSection>
              <InlineAlert tone="error">{result.error}</InlineAlert>
            </SidebarSection>
          )}
        </>
      ),
      layers: null,
      imageNote: 'No terrain layer available.',
    }
  const { display, insideCells } = result
  const station = profile ? Math.min(cursor, profile.points.length - 1) : 0
  const surfaceNote = terrainImageNote(surface, display, { mode: layer, opacity, contours, ...light, waterLevel })
  return {
    imageNote: [surfaceNote, !opacity && drainage.caption && surface.name, drainage.caption]
      .filter(Boolean)
      .join(' · '),
    panel: (
      <>
        {sourcePanel}
        <DisplayPanel
          display={display}
          surface={surface}
          insideCells={insideCells}
          mode={layer}
          onMode={setMode}
          onPosition={setPosition}
          opacity={opacity}
          onOpacity={setOpacity}
          contours={contours}
          onContours={setContours}
          interval={interval}
          onInterval={setInterval}
          light={light}
          onLight={setLight}
          waterLevel={waterLevel}
          onWater={(level) => setWater(level == null ? undefined : { sourceId, siteKey, level })}
          drainage={drainage.panel}
        />
        <ProfilePanel
          surface={surface}
          profile={profile}
          cursor={station}
          onCursor={setCursor}
          draw={() =>
            onDraw({
              tool: 'profile',
              onFinish(points) {
                if (
                  points.length !== 2 ||
                  points.some(([lon, lat]) => !Number.isFinite(lon + lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
                )
                  return
                setTransect({ siteKey, points })
                setCursor(0)
              },
            })
          }
          clear={() => setTransect(undefined)}
        />
      </>
    ),
    layers: (
      <>
        <TerrainLayers
          display={display}
          mode={layer}
          opacity={opacity / 100}
          contours={contours}
          profile={profile}
          cursor={station}
        />
        {drainage.layers}
        {!drawing && (
          <TerrainReadout
            site={site}
            surface={surface}
            upstreamAt={drainage.upstreamAt}
            analysisAt={typeof layer === 'string' ? undefined : layer.readAt}
          />
        )}
      </>
    ),
  }
}
