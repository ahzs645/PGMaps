import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Footprints, Pause, Play } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useFetchData } from '@/hooks/useFetchData'
import type { Conditions } from '@/lib/engines/conditions'
import { surveyCrowns } from '@/lib/forestry/crowns'
import { DEFAULT_LOCALE } from '@/lib/format'
import { localFrame } from '@/lib/geo/sceneCamera'
import { decodeLandscape } from './dev-lidar/change/landscape'
import { decodeTile, flights, sites, type Site } from './dev-lidar/change/surveys'
import { drawCrowns } from './dev-lidar/walk/crownFit'
import { decodeHectare, groundSampler } from './dev-lidar/walk/hectare'
import { WalkStage, type WalkClock } from './dev-lidar/walk/WalkStage'
import { chooseWalk, WALK_SECONDS } from './dev-lidar/walk/walkPath'
import { measuredShrubs, type FarTree } from './dev-lidar/walk/walkScene'

/** The November 2021 survey: the denser of the two. */
const FLIGHT = 1
/** The far trees are the wider landscape's, kept clear of the tile, whose own are drawn. */
const TILE_HALF = 100
/**
 * Four on an early autumn afternoon: long shadows, and sun on all three slopes. On the survey's own days in late
 * November the hillside, which faces north, is in shade from morning to evening.
 */
const CONDITIONS: Conditions = {
  sun: { kind: 'clock', time: '16:00', date: '2021-09-21', timeZone: 'America/Los_Angeles' },
  weather: 'clear',
  cloudCover: 0.1,
  visibilityKm: 30,
}

function useWalk(site: Site) {
  const tile = useFetchData(`/data/lidar/plumas/${site}.json.gz`, {
    transform: (x) => decodeTile(site, x as Parameters<typeof decodeTile>[1]),
  })
  const dense = useFetchData(`/data/lidar/walk/${site}.json.gz`, {
    transform: (x) => decodeHectare(site, x as Parameters<typeof decodeHectare>[1]),
  })
  const wide = useFetchData('/data/lidar/plumas/landscape.json.gz', {
    transform: (x) => decodeLandscape(x as Parameters<typeof decodeLandscape>[0]),
  })
  const parts = [tile, dense, wide]
  const ready = useMemo(() => {
    if (!tile.data || !dense.data || !wide.data) return null
    const hectare = dense.data
    const [lng, lat] = tile.data.site
    const [centreEast, centreNorth] = localFrame([lng, lat]).offset(wide.data.center)
    const epoch = wide.data.epochs[FLIGHT]
    const ground = groundSampler(tile.data.scans[FLIGHT].ground, tile.data.z, hectare.skyline, {
      decimetres: epoch.ground,
      east: centreEast,
      north: centreNorth,
    })
    const crowns = surveyCrowns(tile.data.scans[FLIGHT]).asymmetric.trees
    const shrubs = measuredShrubs(hectare)
    const far: FarTree[] = []
    for (let i = 0; i < epoch.trees.length; i += 3) {
      const east = epoch.trees[i] + centreEast
      const north = epoch.trees[i + 1] + centreNorth
      if (Math.max(Math.abs(east), Math.abs(north)) > TILE_HALF) far.push([east, north, epoch.trees[i + 2] / 10])
    }
    return {
      walk: chooseWalk(crowns, shrubs, ground),
      scene: {
        origin: { lng, lat },
        zero: tile.data.z,
        hectare,
        crowns,
        drawings: drawCrowns(crowns, hectare.points),
        shrubs,
        far,
        ground,
      },
      trees: crowns.filter(([x, y]) => Math.abs(x) < 50 && Math.abs(y) < 50).length,
    }
  }, [tile.data, dense.data, wide.data])
  return {
    ready,
    error: parts.find((p) => p.error)?.error ?? null,
    retry: () => parts.forEach((p) => p.error && p.retry()),
  }
}

const count = (n: number) => n.toLocaleString(DEFAULT_LOCALE)

export default function DevLidarWalk() {
  useDocumentTitle('Walk a LiDAR hectare · PGMaps Dev')
  const [params, setParams] = useSearchParams()
  const asked = params.get('site')
  const site: Site = asked && asked in sites ? (asked as Site) : 'hillside'
  const [clock, setClock] = useState<WalkClock>(() => {
    const at = params.has('t') ? Number(params.get('t')) : NaN
    return Number.isFinite(at)
      ? { playing: false, seconds: Math.max(0, Math.min(WALK_SECONDS, at)), wipe: null }
      : { playing: true, seconds: 0, wipe: null }
  })
  const { ready, error, retry } = useWalk(site)
  const sidebar = (
    <MapSidebarShell
      title="Walk a hectare"
      subtitle="Plumas County, CA · USGS 3DEP"
      icon={Footprints}
      className={MAP_SIDEBAR_CLASS}
      actions={
        <Button asChild variant="ghost" size="icon">
          <Link to="/dev/lidar/change/" aria-label="LiDAR change" title="LiDAR change">
            <ArrowLeft />
          </Link>
        </Button>
      }
    >
      <SidebarSection title="Site">
        <SegmentedControl<Site>
          label="Site"
          value={site}
          onChange={(id) => {
            setParams({ site: id }, { replace: true })
            setClock({ playing: true, seconds: 0, wipe: null })
          }}
          options={(Object.keys(sites) as Site[]).map((id) => ({ value: id, label: sites[id].name }))}
        />
      </SidebarSection>
      <SidebarSection title="Walk">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="icon"
            aria-label={clock.playing ? 'Pause' : 'Play'}
            onClick={() => setClock((c) => ({ ...c, playing: !c.playing, wipe: null }))}
          >
            {clock.playing ? <Pause /> : <Play />}
          </Button>
          <Slider
            aria-label="Seconds into the walk"
            min={0}
            max={WALK_SECONDS}
            step={0.05}
            value={[Math.min(WALK_SECONDS, clock.seconds)]}
            onValueChange={([seconds]) => setClock((c) => ({ ...c, playing: false, seconds }))}
          />
        </div>
        <p className="text-xs text-muted-foreground">Drag across the picture to move the line yourself.</p>
      </SidebarSection>
      {ready && (
        <SidebarSection title="What is measured">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {count(ready.scene.hectare.total)} returns in the hectare, {count(ready.scene.hectare.shown)} drawn. The
            ground, and the place, height and crown shape of {count(ready.trees)} trees and of the shrubs, come from
            them. Tree species, grass, rocks and sky are drawing choices, and so is the light: 4 pm on 21 September.
          </p>
        </SidebarSection>
      )}
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={320}
      mobileSnapTo="collapsed"
      mobilePeekTitle={'Walk · ' + sites[site].name}
      mobilePeekSubtitle="Choose a site or pause the walk"
    >
      <main
        aria-label="LiDAR walk"
        className="absolute inset-0 max-md:top-[calc(3.5rem+env(safe-area-inset-top))] max-md:bottom-[92px]"
      >
        {ready ? (
          <WalkStage
            walk={ready.walk}
            scene={ready.scene}
            conditions={CONDITIONS}
            clock={clock}
            onSeconds={(seconds) => setClock((c) => (c.playing ? { ...c, seconds } : c))}
            onWipe={(wipe) => setClock((c) => ({ ...c, playing: false, wipe }))}
            title={sites[site].name}
            detail={`${count(ready.scene.hectare.shown)} points · ${flights[FLIGHT].label}`}
          />
        ) : (
          <InlineAlert tone={error ? 'error' : undefined} loading={!error}>
            {error ? (
              <>
                This hectare did not load.{' '}
                <Button size="sm" onClick={retry}>
                  Retry
                </Button>
              </>
            ) : (
              'Loading ' + sites[site].name + '…'
            )}
          </InlineAlert>
        )}
      </main>
    </MapSectionLayout>
  )
}
