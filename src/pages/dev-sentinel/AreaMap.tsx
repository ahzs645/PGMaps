import { useEffect, useId, useMemo, useState } from 'react'
import type { Map as MapLibreMap, MapEventType } from 'maplibre-gl'
import kinks from '@turf/kinks'
import { Check, Globe, LocateFixed, Pentagon, Search, Trash2, Undo2, X } from 'lucide-react'
import { pointBounds } from '@pgmaps/geo-toolkit/map/map-fit'
import { MapFillLayer, MapImageLayer } from '@pgmaps/geo-toolkit/map/map-layers'
import { geojsonBasemapStyle } from '@pgmaps/geo-toolkit/map/offline-basemap'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapMarker, MarkerContent, MapScaleBar, useMap } from '@/components/ui/map'
import { MapOverlay, SearchInput } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { withBase } from '@/lib/dataUrl'
import { useStudyAreaRegions } from '@/lib/studyArea/regions'
import { AreaImagery, AreaSketch, type Base } from './AreaTools'
import { validateArea } from './areaHistory'
import type { Point } from './examples'
import { deltaQuad, forestQuad } from './LandMap'
import forestBase from './forest-20210627.webp'
import trueColour from './delta-20240718.webp'

interface Props {
  polygon: GeoJSON.Polygon | null
  onChange: (polygon: GeoJSON.Polygon | null) => void
  events?: GeoJSON.FeatureCollection
}

const bc: [Point, Point] = [
  [-139.1, 48.2],
  [-114.05, 60.1],
]
const districtStyle = geojsonBasemapStyle({
  land: withBase('/data/boundaries/BC/regional_districts.geojson'),
  landColor: '#dcebdc',
  water: '#cee4eb',
  borderColor: '#779c8b',
  borderWidth: 0.8,
  graticule: 2,
})
const districts = districtStyle.sources['basemap-land']
if (districts.type === 'geojson') districts.attribution = '© B.C. · Copernicus Sentinel-2'
// Keep shared imagery above the offline outlines but beneath the user's drawing.
districtStyle.layers.push({ id: 'area-imagery-anchor', type: 'background', paint: { 'background-opacity': 0 } })
const styles = { light: districtStyle, dark: districtStyle }
const anchors = ['Vancouver', 'Prince George', 'Terrace', 'Cranbrook', 'Fort St John']
const basemaps = [
  { value: 'map', label: 'Districts' },
  { value: 'topo', label: 'Topo' },
  { value: 'satellite', label: 'Satellite' },
] as const
// Reserve room above for the tools, including when re-opening a polygon for editing.
const provinceFit = { padding: { top: 112, left: 20, right: 20, bottom: 47 }, duration: 0 }
function frame(map: MapLibreMap, polygon: GeoJSON.Polygon) {
  const bounds = pointBounds(polygon.coordinates[0] as Point[], { minSpan: 0, pad: 0.05 })
  if (bounds)
    map.fitBounds(bounds, { padding: { top: 146, left: 42, right: 42, bottom: 55 }, duration: 0, maxZoom: 16 })
}

function Places({
  open,
  local,
  showLabels,
  close,
}: {
  open: boolean
  local: boolean
  showLabels: boolean
  close: () => void
}) {
  const { map } = useMap()
  const { regions, loading } = useStudyAreaRegions('bcMunicipality', 'municipality')
  const list = useId()
  const [query, setQuery] = useState('')
  const [error, setError] = useState(false)
  const municipalities = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: regions.map((region) => region.feature),
    }),
    [regions],
  )
  const places = useMemo(
    () =>
      regions.map(({ feature, name, bounds: [w, s, e, n] }) => ({
        name: String(feature.properties?.ADMIN_AREA_ABBREVIATION ?? name),
        center: [(w + e) / 2, (s + n) / 2] as Point,
      })),
    [regions],
  )

  function locate(center: Point, zoom: number) {
    map?.jumpTo({ center, zoom })
    setError(false)
    close()
  }
  function search() {
    const value = query.trim()
    const place = places.find((p) => p.name.toLowerCase() === value.toLowerCase())
    if (place) return locate(place.center, 12)
    const [lat, lon, extra] = value.split(/(?:\s*,\s*|\s+)/).map(Number)
    if (extra === undefined && lat >= 48 && lat <= 60.1 && lon >= -140 && lon <= -114) return locate([lon, lat], 14)
    setError(true)
  }
  return (
    <>
      <MapFillLayer
        layerOrder={-3}
        visible={local}
        data={municipalities}
        fillColor="#5a996b"
        fillOpacity={0.15}
        lineColor="#739675"
        lineWidth={0.8}
        lineOpacity={0.75}
      />
      {local &&
        showLabels &&
        places
          .filter((p) => anchors.includes(p.name))
          .map(({ name, center }) => (
            <MapMarker
              key={name}
              anchor={name === 'Terrace' || name === 'Vancouver' ? 'right' : 'center'}
              longitude={center[0]}
              latitude={center[1]}
              onClick={() => locate(center, 12)}
            >
              <MarkerContent>
                <button className="rounded border border-emerald-900/20 bg-white/90 px-1 py-0.5 text-[11px] font-semibold text-emerald-950 shadow-sm hover:bg-white">
                  {name}
                </button>
              </MarkerContent>
            </MapMarker>
          ))}
      {open && (
        <MapOverlay className="left-2 top-2 w-80 max-w-[calc(100%-4.5rem)] rounded-xl p-1.5 shadow-md">
          <form
            className="flex items-center"
            onSubmit={(e) => {
              e.preventDefault()
              search()
            }}
          >
            <SearchInput
              autoFocus
              className="min-w-0"
              list={list}
              value={query}
              aria-label="B.C. municipality or latitude, longitude"
              placeholder="Town or lat, lon"
              onChange={(e) => {
                setQuery(e.target.value)
                setError(false)
              }}
            />
            <datalist id={list}>
              {places.map((p) => (
                <option key={p.name} value={p.name} />
              ))}
            </datalist>
            <Button type="submit" size="icon" variant="ghost" aria-label="Go to place">
              <Search />
            </Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Close search" onClick={close}>
              <X />
            </Button>
          </form>
          <p role="status" className="px-1 py-0.5 text-xs">
            {loading
              ? 'Loading municipalities…'
              : error
                ? 'Choose a municipality or enter B.C. coordinates.'
                : 'Try Prince George or 53.63, -122.32'}
          </p>
        </MapOverlay>
      )}
    </>
  )
}

function AreaContent({ polygon, onChange, events }: Props) {
  const { map } = useMap()
  const [base, setBase] = useState<Base>('map')
  const [tileWarning, setTileWarning] = useState(false)
  const [searching, setSearching] = useState(false)
  const [edit, setEdit] = useState<{ source: Props['polygon']; points: Point[] } | null>(null)
  const [error, setError] = useState('')
  // A saved selection can replace an unfinished drawing or an open search.
  if (edit && edit.source !== polygon) setEdit(null)
  if (searching && polygon) setSearching(false)
  const draft = edit?.points ?? null
  const selection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: polygon ? [{ type: 'Feature', properties: {}, geometry: polygon }] : [],
    }),
    [polygon],
  )

  useEffect(() => {
    if (map && polygon) frame(map, polygon)
  }, [map, polygon])
  useEffect(() => {
    if (!map || base === 'map') return
    const unavailable = (event: MapEventType['error'] & { sourceId?: string }) => {
      if (!event.sourceId?.startsWith('raster-src-')) return
      setTileWarning(true)
      setBase('map')
    }
    map.on('error', unavailable)
    return () => {
      map.off('error', unavailable)
    }
  }, [map, base])

  function draw(points: Point[]) {
    setError('')
    setTileWarning(false)
    setEdit({ source: polygon, points })
  }
  function finish() {
    if (!draft || draft.length < 3) return
    const shape: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[...draft, draft[0]]] }
    if (
      new Set(draft.map((p) => p.join(','))).size !== draft.length ||
      kinks({ type: 'Feature', properties: {}, geometry: shape }).features.length
    ) {
      setError('Move repeated corners or crossing edges apart.')
      return
    }
    const invalid = validateArea(shape)
    if (invalid) return setError(invalid)
    setEdit(null)
    onChange(shape)
  }

  return (
    <>
      <MapImageLayer url={trueColour} coordinates={deltaQuad} opacity={1} layerOrder={-2} visible={base === 'map'} />
      <MapImageLayer url={forestBase} coordinates={forestQuad} opacity={1} layerOrder={-1} visible={base === 'map'} />
      <AreaImagery base={base} />
      {events && (
        <MapFillLayer
          data={events}
          layerOrder={1}
          visible={!draft}
          fillColor={['coalesce', ['get', 'color'], ['case', ['==', ['get', 'kind'], 'fire'], '#f36c3e', '#edbf48']]}
          fillOpacity={0.35}
          lineColor="#392f20"
          lineWidth={1}
          lineOpacity={0.8}
        />
      )}
      <MapFillLayer
        data={selection}
        layerOrder={2}
        visible={!draft}
        fillColor="#319fc8"
        fillOpacity={events?.features.length ? 0.04 : 0.18}
        lineColor="#076487"
        lineWidth={3}
        lineOpacity={1}
      />
      <Places
        open={searching}
        close={() => setSearching(false)}
        local={base === 'map'}
        showLabels={!draft && !polygon}
      />
      {draft && (
        <>
          <AreaSketch
            points={draft}
            onAdd={(p) => draw([...draft, p])}
            onFinish={finish}
            onRemoveLast={() => draw(draft.slice(0, -1))}
          />
          {draft.map(([lng, lat], i) => (
            <MapMarker
              key={i}
              longitude={lng}
              latitude={lat}
              draggable
              onClick={() => {
                if (i === 0) finish()
              }}
              onDragEnd={({ lng, lat }) => draw(draft.map((p, j) => (j === i ? [lng, lat] : p)))}
            >
              <MarkerContent className="cursor-move">
                <span className="flex size-6 items-center justify-center rounded-full border-2 border-white bg-sky-800 text-xs font-semibold text-white shadow">
                  {i + 1}
                </span>
              </MarkerContent>
            </MapMarker>
          ))}
        </>
      )}
      {!searching && (
        <MapOverlay className="left-2 top-2 max-w-[calc(100%-4.5rem)] space-y-1 rounded-xl bg-background/95 p-1.5 shadow-md">
          <SegmentedControl<Base>
            label="Basemap"
            value={base}
            options={basemaps}
            onChange={(value) => {
              setBase(value)
              setTileWarning(false)
            }}
            size="sm"
          />
          <div className="flex items-center justify-between gap-0.5">
            {draft ? (
              <>
                <Button size="sm" onClick={finish} disabled={draft.length < 3}>
                  <Check />
                  Finish
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Undo last point"
                  title="Undo last point"
                  disabled={!draft.length}
                  onClick={() => draw(draft.slice(0, -1))}
                >
                  <Undo2 />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" onClick={() => draw(polygon ? (polygon.coordinates[0].slice(0, -1) as Point[]) : [])}>
                  <Pentagon />
                  {polygon ? 'Edit polygon' : 'Draw polygon'}
                </Button>
                {polygon ? (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Zoom to polygon"
                      title="Zoom to polygon"
                      onClick={() => map && frame(map, polygon)}
                    >
                      <LocateFixed />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Clear polygon"
                      title="Clear polygon"
                      onClick={() => onChange(null)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Find a place"
                      title="Find a place"
                      onClick={() => setSearching(true)}
                    >
                      <Search />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Zoom to B.C."
                      title="Zoom to B.C."
                      onClick={() => map && map.fitBounds(bc, provinceFit)}
                    >
                      <Globe />
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
          {draft && (
            <p role="status" className="max-w-52 px-1 text-xs">
              {error || (draft.length < 3 ? 'Tap at least 3 corners · 50 km max' : 'Drag corners to adjust the shape.')}
            </p>
          )}
          {tileWarning && !draft && (
            <p role="status" className="max-w-52 px-1 text-xs">
              Tiles offline · Districts shown
            </p>
          )}
        </MapOverlay>
      )}
    </>
  )
}

export function AreaMap(props: Props) {
  return (
    <Map
      styles={styles}
      bounds={bc}
      fitBoundsOptions={provinceFit}
      renderWorldCopies={false}
      controls={<MapControls position="top-right" className="!top-3" />}
    >
      <AreaContent {...props} />
      <MapScaleBar maxWidth={75} />
    </Map>
  )
}
