import { facilities } from './AccessLayers'
import { belowToolbar, cameraTop } from './mobileToolbar'
import { useRead } from '@/lib/state/web/hooks'
import { roofAtom } from './state/web'
import { approach, sportStop, roofVertices } from './sportCentre'
import rawForestry from './unbc-187629.geojson?raw'
import rawSport from './unbc-187677.geojson?raw'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Focus, ScanLine } from 'lucide-react'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { sceneLayer } from '@/lib/geo/sceneLayers'
import { STREET_RASTER_STYLE } from '@/lib/geo/streetRasterStyle'
import { SATELLITE } from '../dev-georeference/ReferencePane'
import type { LocalDraft } from '../dev-georeference/drafts'
import type { FittedTransformation } from '../dev-georeference/transforms'
import type { Outline, Place } from './campus'
import { city, cityLines, CITY_URL, extent, fitCampus, mapVertices, original, pixel, shellHash } from './alignment'
import { MatchCorners } from './MatchCorners'
import { initialDraft, type Overview } from './campusJourney'
import type { Entrance } from './entrances'
import type { Walking, Stop } from './walking'
import {
  createTrailData,
  TraceLines,
  TrailLayers,
  Shelter,
  PathPicker,
  Pin,
  JourneyLayers,
  EntranceLayers,
} from './TrailLayers'
import type { Planner } from './TrailPlanner'

const forestry = JSON.parse(rawForestry) as GeoJSON.Feature<GeoJSON.Polygon>
const sport = JSON.parse(rawSport) as GeoJSON.Feature<GeoJSON.Polygon>
const mainRing = city.geometry.coordinates[0]
const sportRing = sport.geometry.coordinates[0]
const bounds = extent([...mainRing, ...sportRing])
const outlines: typeof cityLines = {
  type: 'FeatureCollection',
  features: [
    ...cityLines.features,
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'MultiLineString', coordinates: forestry.geometry.coordinates },
    },
    { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: sport.geometry.coordinates } },
  ],
}
const entry: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: approach } }],
}

function SportRoof() {
  const { map, isLoaded } = useMap()
  const { data, error } = useRead(roofAtom)
  useEffect(() => {
    if (!map || !isLoaded || !data) return
    const layer = sceneLayer('unbc-sport-roof', data.center, roofVertices(data))
    map.addLayer(layer)
    return () => {
      if (map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [map, isLoaded, data])
  return error ? (
    <div style={belowToolbar} className="absolute left-3 top-32 rounded-lg bg-background p-2 text-xs">
      Sport Centre roof unavailable
    </div>
  ) : null
}
const layers = [
  { label: '3D model', value: 'model' },
  { label: 'City outline', value: 'outline' },
] as const

function Buildings({
  drawing,
  fit,
  outline,
  focus,
  sportFocus,
}: {
  drawing: Outline
  fit: FittedTransformation
  outline: boolean
  focus: number
  sportFocus: boolean
}) {
  const { map, isLoaded } = useMap()
  const framed = useRef<{ map: typeof map; focus: number; outline: boolean; sportFocus: boolean } | null>(null)
  useEffect(() => {
    if (!map || !isLoaded) return
    if (
      framed.current?.map === map &&
      framed.current.focus === focus &&
      framed.current.outline === outline &&
      framed.current.sportFocus === sportFocus
    )
      return
    framed.current = { map, focus, outline, sportFocus }
    const { clientWidth: w, clientHeight: h } = map.getContainer()
    const bearing = sportFocus ? -17 : w > h * 1.2 ? -67 : 0
    const compact = w < 600
    const camera = map.cameraForBounds(sportFocus ? extent(sportRing) : bounds, {
      bearing,
      padding: {
        top: cameraTop(map.getContainer(), compact ? 108 : 72, 0.2),
        right: 42,
        bottom: Math.min(compact ? 176 : 74, h * 0.29),
        left: 42,
      },
      maxZoom: sportFocus ? 19 : 18,
    })
    if (camera) map.jumpTo({ ...camera, bearing, pitch: outline ? 0 : 38 })
  }, [map, isLoaded, focus, outline, sportFocus])
  useEffect(() => {
    if (!map || !isLoaded || outline) return
    const layer = sceneLayer('unbc-visitor-shell', fit.forward(pixel(0, 0)), mapVertices(drawing, fit))
    map.addLayer(layer)
    return () => {
      if (map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [map, isLoaded, outline, drawing, fit])
  return null
}

export default function CityMap({
  drawing,
  network,
  sportFocus,
  planner,
  overview,
  review,
  activeStep,
  onStep,
  outdoorFrom,
  outdoorTo,
  onOutdoor,
  hash,
  place,
  onEnter,
  onLocate,
}: {
  drawing: Outline
  network: Walking
  sportFocus: boolean
  planner?: Planner
  overview?: Overview
  review?: Entrance
  activeStep?: number
  onStep: (i?: number) => void
  outdoorFrom?: Stop
  outdoorTo?: Stop
  onOutdoor: (stop: Stop) => void
  hash: string
  place?: Place
  onEnter: (id: string) => void
  onLocate: (place: Place) => void
}) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(initialDraft)
  const [mode, setMode] = useState<'model' | 'outline'>('model')
  const [base, setBase] = useState<'satellite' | 'street'>('satellite')
  const [focus, setFocus] = useState(0)
  const project = saved.draft?.project ?? original
  const fit = useMemo(() => fitCampus(project), [project])
  const data = useMemo(() => createTrailData(network), [network])
  const campus = !planner && !overview && !review
  const outline = mode === 'outline'
  const style = base === 'satellite' ? SATELLITE : STREET_RASTER_STYLE
  const styles = useMemo(() => ({ light: style, dark: style }), [style])
  function apply(draft: LocalDraft) {
    setSaved({ draft, warning: '' })
    setEditing(false)
    setMode('model')
    setFocus((n) => n + 1)
  }
  if (hash !== shellHash)
    return (
      <div className="absolute inset-0 grid place-items-center bg-background p-6">
        <InlineAlert title="Check campus alignment" tone="warning">
          The visitor drawing has changed. Check its corners against the City outline before showing it on the map.
        </InlineAlert>
      </div>
    )
  const target = place && fit.forward(pixel(...place.local))
  return (
    <div className="absolute inset-0 bg-slate-200" data-testid="unbc-city-map">
      <Map
        styles={styles}
        center={fit.forward(pixel(0, 0))}
        zoom={16}
        maxZoom={21}
        controls={<MapControls position="bottom-right" showCompass draggableCompass />}
        canvasContextAttributes={{ antialias: true }}
      >
        {review ? (
          <EntranceLayers trails={data} entrance={review} open={() => onLocate(review.door)} />
        ) : planner ? (
          <TrailLayers data={data} plan={planner} />
        ) : overview ? (
          <JourneyLayers trails={data} overview={overview} activeStep={activeStep} onStep={onStep} />
        ) : (
          <Buildings drawing={drawing} fit={fit} outline={outline} focus={focus} sportFocus={sportFocus} />
        )}
        {!campus && (
          <MapLineLayer data={outlines} layerOrder={10} color="#ffffff" width={1.5} opacity={0.8} interactive={false} />
        )}
        {campus && outline && <MapLineLayer data={outlines} color="#ffbf36" width={3} interactive={false} />}
        {campus && !outline && <SportRoof />}
        {campus && !place && !sportFocus && !outline && (
          <>
            <MapMarker longitude={-122.815882} latitude={53.893286}>
              <MarkerContent>
                <Button size="xs" aria-label="Explore Building 11" onClick={() => onEnter('11')}>
                  11
                </Button>
              </MarkerContent>
            </MapMarker>
            <MapMarker longitude={-122.81235} latitude={53.88898}>
              <MarkerContent>
                <Button size="xs" aria-label="Explore Building 14" onClick={() => onEnter('14')}>
                  14
                </Button>
              </MarkerContent>
            </MapMarker>
          </>
        )}
        {campus && sportFocus && (
          <>
            <MapLineLayer
              data={entry}
              layerOrder={35}
              color="#d45505"
              width={5}
              dashArray={[1.5, 1.8]}
              interactive={false}
            />
            <MapMarker longitude={sportStop.coordinate[0]} latitude={sportStop.coordinate[1]} anchor="bottom">
              <MarkerContent>
                <Button
                  variant="outline"
                  size="xs"
                  className="border-orange-500 shadow"
                  onClick={() => onOutdoor(sportStop)}
                >
                  14-200 · Estimate
                </Button>
              </MarkerContent>
            </MapMarker>
          </>
        )}
        {campus && !outline && (
          <>
            <TraceLines data={data} dim />
            <PathPicker data={data} pick={onOutdoor} />
            {outdoorFrom?.id !== 'P01' && outdoorTo?.id !== 'P01' && (
              <Shelter data={data} pick={() => onOutdoor(data.shelter)} />
            )}
            {outdoorFrom && <Pin label="A" coordinate={outdoorFrom.coordinate} />}
            {outdoorTo && <Pin label="B" coordinate={outdoorTo.coordinate} />}
          </>
        )}
        {campus &&
          !outline &&
          !sportFocus &&
          !place &&
          drawing.labels.map(([id, x, , z]) => {
            const [lng, lat] = fit.forward(pixel(x / 1000, z / 1000))
            return (
              <MapMarker longitude={lng} latitude={lat} key={id}>
                <MarkerContent>
                  <button
                    type="button"
                    className="rounded-md bg-background/95 px-2 py-1 text-xs font-semibold text-foreground shadow transition hover:bg-primary hover:text-primary-foreground"
                    aria-label={'Enter building ' + id}
                    onClick={() => onEnter(id)}
                  >
                    {id}
                  </button>
                </MarkerContent>
              </MapMarker>
            )
          })}
        {campus && place && target && (
          <MapMarker longitude={target[0]} latitude={target[1]}>
            <MarkerContent>
              <Button size="sm" onClick={() => onLocate(place)}>
                Go inside · {place.name}
              </Button>
            </MarkerContent>
          </MapMarker>
        )}
      </Map>
      {campus && (
        <>
          {!sportFocus && (
            <div style={belowToolbar} className="absolute right-3 top-3">
              <Button
                variant="outline"
                size="sm"
                aria-label="Match points"
                className="shadow"
                onClick={() => setEditing(true)}
              >
                <ScanLine /> <span className="hidden sm:inline">Match points</span>
              </Button>
            </div>
          )}
          <div style={belowToolbar} className="absolute left-3 top-16 flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Campus on map"
              fullWidth={false}
              value={mode}
              onChange={setMode}
              options={layers}
              variant="solid"
              className="bg-background shadow"
            />
            <Button
              variant="outline"
              size="icon"
              aria-label={sportFocus ? 'Fit Sport Centre' : 'Fit campus on map'}
              onClick={() => setFocus((n) => n + 1)}
            >
              <Focus />
            </Button>
          </div>
        </>
      )}
      <div className="absolute bottom-[calc(var(--map-bottom-left-controls-height,0px)+0.75rem)] left-3 max-w-[calc(100%-5rem)] space-y-1 rounded-lg border bg-background/95 px-3 py-2 text-xs shadow">
        <div className="flex flex-wrap items-center gap-2">
          <strong>
            {review
              ? 'Unverified gap · ' + review.gap.toFixed(1) + ' m'
              : planner
                ? 'UNBC trails'
                : overview
                  ? 'Provisional walk'
                  : sportFocus
                    ? '14 · Northern Sport Centre'
                    : '3333 University Way'}
          </strong>
          <Button variant="outline" size="xs" onClick={() => setBase(base === 'satellite' ? 'street' : 'satellite')}>
            {base === 'satellite' ? 'Street map' : 'Satellite'}
          </Button>
        </div>
        <div className="text-muted-foreground">
          <ExternalLink href={CITY_URL}>City of Prince George · 187676 / 187677</ExternalLink>
          {campus && !outline && <span> · LidarBC 2024</span>}
          {campus && !sportFocus && fit.stats.check.count > 0 && (
            <span className="hidden sm:inline"> · {fit.stats.check.groundMetres.rmse?.toFixed(2)} m check RMS</span>
          )}
        </div>
        {planner?.access.vehicles && (
          <div>
            <ExternalLink href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors · ODbL
            </ExternalLink>
          </div>
        )}
        {planner && planner.access.priority !== 'off' && (
          <div>
            <ExternalLink href={facilities}>UNBC Facilities · 2019 snow priorities</ExternalLink>
          </div>
        )}
        {saved.warning && <p>{saved.warning}</p>}
      </div>
      {editing && campus && (
        <MatchCorners
          drawing={drawing}
          project={project}
          revision={saved.draft?.revision ?? null}
          onApply={apply}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  )
}
