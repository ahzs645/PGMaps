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
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { ExternalLink } from '@/components/ui/text-button'
import { sceneLayer } from '@/lib/geo/sceneLayers'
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
  EstimateLines,
  TraceLines,
  TrailLayers,
  Shelter,
  PathPicker,
  Pin,
  JourneyLayers,
  EntranceLayers,
} from './TrailLayers'
import type { Planner } from './TrailPlanner'
import { IndoorLegend } from './IndoorLegend'
import { campusPalette, drawnRgb, indoorLegend } from './presentation'
import { useDark } from './useDark'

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

// The campus model is the floor drawing's own outline, and the Sport Centre's roof stands beside it:
// in dark appearance both are seen as the drawings are, through `drawnRgb`. In place, on the
// colours of `sceneLayer` vertices (XYZ then RGB from 0 to 1).
function seenAsDrawn(vertices: Float32Array, dark: boolean) {
  if (dark)
    for (let i = 3; i < vertices.length; i += 6) {
      const rgb = drawnRgb([vertices[i] * 255, vertices[i + 1] * 255, vertices[i + 2] * 255], true)
      for (let k = 0; k < 3; k++) vertices[i + k] = rgb[k] / 255
    }
  return vertices
}

function SportRoof({ dark }: { dark: boolean }) {
  const { map, isLoaded } = useMap()
  const { data, error } = useRead(roofAtom)
  useEffect(() => {
    if (!map || !isLoaded || !data) return
    const layer = sceneLayer('unbc-sport-roof', data.center, seenAsDrawn(roofVertices(data), dark))
    map.addLayer(layer)
    return () => {
      if (map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [map, isLoaded, data, dark])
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
  dark,
}: {
  drawing: Outline
  fit: FittedTransformation
  outline: boolean
  focus: number
  sportFocus: boolean
  dark: boolean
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
    const layer = sceneLayer(
      'unbc-visitor-shell',
      fit.forward(pixel(0, 0)),
      seenAsDrawn(mapVertices(drawing, fit), dark),
    )
    map.addLayer(layer)
    return () => {
      if (map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [map, isLoaded, outline, drawing, fit, dark])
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
  // The street map is the app's own, light or dark with the appearance; imagery is the same in both.
  const styles = useMemo(() => (base === 'satellite' ? { light: SATELLITE, dark: SATELLITE } : undefined), [base])
  const dark = useDark()
  const palette = campusPalette(dark)
  const drawn = new Set<string>()
  if (campus && !outline) for (const id of ['building', 'path', 'estimate']) drawn.add(id)
  if (planner) drawn.add('path')
  if (planner?.mode === 'walk') drawn.add('estimate')
  if (review) for (const id of ['path', 'route-gap']) drawn.add(id)
  if (overview) {
    drawn.add('path')
    drawn.add('route-outdoors')
    if (overview.indoor.length) drawn.add('route-indoors')
    if (overview.links.length) drawn.add('route-gap')
    const section = activeStep === undefined ? undefined : overview.sections[activeStep]
    // An estimated step is drawn as an unconfirmed link, not as the current step.
    if (section?.length && !overview.links.includes(section)) drawn.add('route-current')
  }
  const legend = indoorLegend('campus', { dark, route: true }).filter((entry) => drawn.has(entry.id))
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
    <div className="absolute inset-0 bg-muted" data-testid="unbc-city-map">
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
          <Buildings drawing={drawing} fit={fit} outline={outline} focus={focus} sportFocus={sportFocus} dark={dark} />
        )}
        {!campus && (
          <MapLineLayer
            data={outlines}
            layerOrder={10}
            color={base === 'satellite' ? '#ffffff' : palette.buildingOutline}
            width={1.5}
            opacity={0.8}
            interactive={false}
          />
        )}
        {campus && outline && <MapLineLayer data={outlines} color="#ffbf36" width={3} interactive={false} />}
        {campus && !outline && <SportRoof dark={dark} />}
        {campus && !place && !sportFocus && !outline && (
          <>
            <MapMarker longitude={-122.815882} latitude={53.893286}>
              <MarkerContent>
                <BuildingBadge
                  id="11"
                  label="Explore Building 11"
                  colours={palette.badge}
                  onClick={() => onEnter('11')}
                />
              </MarkerContent>
            </MapMarker>
            <MapMarker longitude={-122.81235} latitude={53.88898}>
              <MarkerContent>
                <BuildingBadge
                  id="14"
                  label="Explore Building 14"
                  colours={palette.badge}
                  onClick={() => onEnter('14')}
                />
              </MarkerContent>
            </MapMarker>
          </>
        )}
        {campus && sportFocus && (
          <>
            <MapLineLayer
              data={entry}
              layerOrder={35}
              color={palette.estimate}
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
            <EstimateLines data={data} />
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
                  <BuildingBadge
                    id={id}
                    label={'Enter building ' + id}
                    colours={palette.badge}
                    onClick={() => onEnter(id)}
                  />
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
        <MapFloatingPanel
          position="bottom-left"
          data-map-chrome
          className="max-w-[calc(100%-5rem)] space-y-1 rounded-lg border bg-background/95 px-3 py-2 text-xs shadow"
        >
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
            <ExternalLink href={CITY_URL}>Building outlines · City of Prince George · 187676 / 187677</ExternalLink>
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
        </MapFloatingPanel>
        <IndoorLegend entries={legend} />
      </Map>
      {campus && (
        <>
          {!sportFocus && (
            <div style={belowToolbar} className="absolute right-3 top-3" data-map-chrome>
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
          <div
            style={belowToolbar}
            className="absolute left-3 top-16 flex flex-wrap items-center gap-2"
            data-map-chrome
          >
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
              aria-label={sportFocus ? 'Fit Sport Centre' : 'Fit campus'}
              onClick={() => setFocus((n) => n + 1)}
            >
              <Focus />
            </Button>
          </div>
        </>
      )}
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

/** A building number on the campus map, as the phone draws it. */
function BuildingBadge({
  id,
  label,
  colours,
  onClick,
}: {
  id: string
  label: string
  colours: { building: string; text: string }
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className="rounded-md border border-white px-1.5 py-0.5 text-xs font-bold shadow transition hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ backgroundColor: colours.building, color: colours.text }}
      onClick={onClick}
    >
      {id}
    </button>
  )
}
