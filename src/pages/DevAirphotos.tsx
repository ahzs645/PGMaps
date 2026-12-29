import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Camera } from 'lucide-react'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { Map, MapControls } from '@/components/ui/map'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink } from '@/components/ui/text-button'
import { SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { AirphotoYears, type ShownAirphoto } from '@/components/airphotos/AirphotoYears'
import { useAirphotosAt } from '@/components/airphotos/useAirphotos'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { CENTROIDS_CREDIT, STAC_CREDIT } from '@/lib/airphotos/reads'
import { AirphotoMapLayers, PickPoint } from './dev-airphotos/AirphotoMapLayers'

/** A forest road north-west of Prince George, where the camera starts without a point. */
const START: [number, number] = [-122.905, 54.2957]

function parsePoint(value: string | null): [number, number] | null {
  const parts = value?.split(',').map(Number)
  if (!parts || parts.length !== 2 || !parts.every(Number.isFinite)) return null
  const [lon, lat] = parts
  return Math.abs(lon) <= 180 && Math.abs(lat) <= 90 ? [lon, lat] : null
}

const OPACITIES = [
  { value: '1', label: 'Photo' },
  { value: '0.6', label: '60%' },
  { value: '0.3', label: '30%' },
] as const

/**
 * Historic air photos at a point: click the map, and the province's frames whose estimated footprint
 * holds it are read and listed a year at a time (the best frame of each year), each shown with the
 * point marked and laid on the map, on its estimated footprint or, where New Graph's catalogue has it,
 * as fly placed it.
 */
export default function DevAirphotos() {
  useDocumentTitle('Historic air photos · PGMaps')
  const [params, setParams] = useSearchParams()
  const point = parsePoint(params.get('at'))
  const { state, load } = useAirphotosAt(point)
  const [shown, setShown] = useState<ShownAirphoto | null>(null)
  const [opacity, setOpacity] = useState<(typeof OPACITIES)[number]['value']>('1')
  const arrival = useRef(point)

  const pick = useCallback(
    (p: [number, number]) => {
      const at = `${p[0].toFixed(5)},${p[1].toFixed(5)}`
      const next = new URLSearchParams(window.location.search)
      next.set('at', at)
      setParams(next, { replace: true })
      setShown(null)
      void load([Number(p[0].toFixed(5)), Number(p[1].toFixed(5))])
    },
    [load, setParams],
  )
  // A link with a point reads it once on arrival, as a click would.
  useEffect(() => {
    if (arrival.current) void load(arrival.current)
  }, [load])

  const years = state.status === 'done' ? state.years : []
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Historic air photos"
      subtitle="BC's air photo frames over a point, one a year, for dating a road, a crossing or a clearing."
      icon={Camera}
      back={<ForestryBackLink />}
    >
      <SidebarSection title="Point">
        <p className="text-xs text-muted-foreground" data-testid="airphoto-point-text">
          {point ? `${point[1].toFixed(5)}, ${point[0].toFixed(5)}` : 'Click the map to choose a point.'}
        </p>
        <SegmentedControl
          size="sm"
          label="Photo opacity on the map"
          value={opacity}
          options={OPACITIES}
          onChange={setOpacity}
        />
      </SidebarSection>
      <SidebarSection title="Frames by year">
        <ListState
          loading={state.status === 'loading'}
          loadingLabel={
            state.status === 'loading' && state.count ? `Reading frames… ${state.count}` : 'Reading frames…'
          }
          error={state.status === 'error' ? state.error : null}
          errorTitle="DataBC did not answer"
          empty={state.status === 'done' && years.length === 0}
          emptyLabel="No catalogued frame’s estimated footprint holds this point."
        >
          {state.status === 'done' && (
            <div className="space-y-2">
              <p className="text-2xs text-muted-foreground" data-testid="airphoto-summary">
                {state.read.frames.length.toLocaleString()} frames read within {(state.read.reachM / 1000).toFixed(1)}{' '}
                km; {years.length} {years.length === 1 ? 'year has' : 'years have'} a frame over the point.
                {state.placed.size > 0 && ` ${state.placed.size} placed by fly in stac-airphoto-bc.`}
              </p>
              {state.read.truncated && (
                <InlineAlert tone="warning">DataBC holds more frames round this point than were read.</InlineAlert>
              )}
              {state.placedError && (
                <InlineAlert tone="warning">stac-airphoto-bc did not answer: {state.placedError}</InlineAlert>
              )}
              {point && <AirphotoYears years={years} point={point} placed={state.placed} onShow={setShown} />}
            </div>
          )}
        </ListState>
      </SidebarSection>
      <SidebarSection title="Sources">
        <p className="text-2xs text-muted-foreground">
          {CENTROIDS_CREDIT}, read live from DataBC. Footprints by the method of the fly R package (New Graph
          Environment, MIT). {STAC_CREDIT}.
        </p>
        <div className="flex flex-wrap gap-x-3">
          <ExternalLink href="https://catalogue.data.gov.bc.ca/dataset/0af7544c-f2ad-4553-bb37-889c94d4c571">
            Airphoto Centroids
          </ExternalLink>
          <ExternalLink href="https://github.com/NewGraphEnvironment/fly">fly</ExternalLink>
          <ExternalLink href="https://www.newgraphenvironment.com/stac_airphoto_bc/">stac-airphoto-bc</ExternalLink>
        </div>
      </SidebarSection>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      desktopSidebarWidth={340}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle="Historic air photos"
      mobilePeekSubtitle={point ? `${years.length} years over the point` : 'Click the map to choose a point'}
      sidebar={sidebar}
    >
      <div className="relative h-full" data-testid="airphoto-map">
        <Map
          center={point ?? START}
          zoom={point ? 13 : 11}
          controls={<MapControls position="top-right" className="top-16 md:top-2" />}
        >
          <SatelliteImagery visible />
          <PickPoint onPick={pick} />
          <AirphotoMapLayers point={point} years={years} shown={shown} opacity={Number(opacity)} />
        </Map>
      </div>
    </MapSectionLayout>
  )
}
