import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Crosshair, Footprints, Hand, LocateFixed, MapPin, RotateCcw, X } from 'lucide-react'
import type { MapMouseEvent } from 'maplibre-gl'
import { MapTimeDrag } from '@pgmaps/geo-toolkit/map'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { useWalkCamera } from './dev-isochrone/useWalkCamera'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { InlineAlert, MapSidebarShell, SearchInput } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { CITIES, type CityId } from './dev-flatten/cities'
import { loadModel, snapPoint, type Model } from './dev-flatten/routing'
import { eveningStyle } from './dev-isochrone/basemap'
import { PlaceIcon, PlacePins } from './dev-isochrone/PlacePins'
import { WalkLayers } from './dev-isochrone/WalkLayers'
import {
  filterPlaces,
  MAX_MINUTES,
  SPEED,
  starts,
  walkingNetwork,
  walkingPlaces,
  walkOrigin,
  type WalkPlace,
  type Position,
} from './dev-isochrone/walk'
import './dev-isochrone/walk.css'

const cities = [
  { value: 'sf', label: 'San Francisco' },
  { value: 'pg', label: 'Prince George' },
] as const

const placeColumns = [
  textColumn<WalkPlace>('name', 'Place', (place) => place.name, { width: 240 }),
  numberColumn<WalkPlace>('minutes', 'Walk (min)', (place) => place.minutes),
  textColumn<WalkPlace>('kind', 'Type', (place) => place.kind),
  numberColumn<WalkPlace>('latitude', 'Latitude', (place) => place.lat),
  numberColumn<WalkPlace>('longitude', 'Longitude', (place) => place.lon),
]

export default function DevIsochrone() {
  const [city, setCity] = useState<CityId>('sf')
  const [model, setModel] = useState<Model>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const title = document.title
    document.title = 'Walking distance · PG Maps'
    let active = true
    loadModel(false, city).then(
      (value) => {
        if (active) setModel(value)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
      document.title = title
    }
  }, [city, attempt])

  return (
    <div className="walk-demo">
      {model?.city.id === city ? (
        <Explorer model={model} setCity={setCity} />
      ) : (
        <div className="walk-message">
          {failed ? (
            <InlineAlert tone="error" title="Could not load the walking network">
              <button
                className="underline"
                onClick={() => {
                  setFailed(false)
                  retry(attempt + 1)
                }}
              >
                Try again
              </button>
            </InlineAlert>
          ) : (
            <span role="status">Loading {CITIES[city].name} streets…</span>
          )}
        </div>
      )}
    </div>
  )
}

function Explorer({ model, setCity }: { model: Model; setCity: (city: CityId) => void }) {
  const { city } = model
  const [map, setMap] = useState<MapRef | null>(null)
  const [origin, setOrigin] = useState(() => snapPoint(model, starts[city.id], 'walk'))
  const [limit, setLimit] = useState<number | null>(15)
  const [preview, setPreview] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<WalkPlace>()
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState('')
  const [expanded, setExpanded] = useState(() => window.innerWidth >= 768)
  const [tilted, setTilted] = useState(true)
  const [hint, setHint] = useState(true)
  const [focus, setFocus] = useState(0)
  const center = useMemo<Position>(() => [origin.lon, origin.lat], [origin])
  const styles = useMemo(() => ({ dark: eveningStyle(city) }), [city])
  const places = useMemo(() => walkingPlaces(model), [model])
  const network = useMemo(() => walkingNetwork(model, origin, places), [model, origin, places])
  const minutes = preview ?? limit
  const results = useMemo(() => filterPlaces(network.results, minutes, query), [network, minutes, query])
  const route = useMemo(() => (selected ? network.routeTo(selected.node) : []), [network, selected])
  const refocus = () => setFocus((f) => f + 1)
  const collapsePhone = () => {
    if (window.innerWidth < 768) setExpanded(false)
  }

  useWalkCamera(map, center, tilted, limit, selected, route, focus, preview)

  const tableState = useMapTableState({ url: false })
  const sources = useMemo(
    () => [
      defineTableSource<WalkPlace>({
        id: 'walk-places',
        label: 'Walking results',
        rows: results,
        columns: placeColumns,
        getRowId: (place) => place.id,
        getRowCenter: (place) => [place.lon, place.lat],
      }),
    ],
    [results],
  )
  const table = useMapTable({
    sources,
    state: tableState,
    url: false,
    inlineButton: true,
    buttonLabel: 'Open walking results table',
    buttonClassName: 'walk-table-button',
    flyOnSelect: false,
    selectedRowId: selected?.id ?? null,
    onSelectRow: (place: WalkPlace) => {
      tableState.close()
      choose(place)
    },
  })

  function commit(value: number | null) {
    setNotice('')
    setLimit(value)
    setPreview(null)
    setSelected(undefined)
    setPicking(false)
    setHint(value === null)
    collapsePhone()
    refocus()
  }
  function choose(place?: WalkPlace) {
    setNotice('')
    setSelected(place)
    setHint(false)
    collapsePhone()
    setPicking(false)
  }
  function search(value: string) {
    setPicking(false)
    setQuery(value)
    setSelected(undefined)
    setExpanded(true)
  }
  const moveTo = useCallback(
    (lon: number, lat: number, label?: string) => {
      const point = walkOrigin(model, lon, lat, label)
      if (!point) {
        setNotice('Choose a point within 200 m of a walkable street in ' + city.name + '.')
        return
      }
      setOrigin(point)
      setPicking(false)
      setNotice('')
      setSelected(undefined)
      setQuery('')
      setHint(true)
      collapsePhone()
    },
    [model, city.name],
  )
  useEffect(() => {
    if (!map || !picking) return
    const click = (e: MapMouseEvent) => {
      if ((e.originalEvent.target as Element).closest('.maplibregl-marker')) return
      moveTo(e.lngLat.lng, e.lngLat.lat)
    }
    map.on('click', click)
    const canvas = map.getCanvas()
    canvas.style.cursor = 'crosshair'
    return () => {
      map.off('click', click)
      canvas.style.cursor = ''
    }
  }, [map, picking, moveTo])

  function locate() {
    collapsePhone()
    if (!navigator.geolocation) return setNotice('Location is unavailable. Pick a starting point on the map.')
    setNotice('Finding your location…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => moveTo(coords.longitude, coords.latitude, 'My location'),
      () => setNotice('Location is unavailable. Pick a starting point on the map.'),
      { timeout: 8000 },
    )
  }

  const controls = (
    <div className="walk-filters">
      <SegmentedControl label="City" value={city.id} onChange={setCity} options={cities} className="walk-cities" />
      <div className="walk-budget">
        {minutes === null ? (
          <button type="button" className="walk-chip" onClick={() => commit(15)}>
            <Footprints size={16} /> Add time limit
          </button>
        ) : (
          <button type="button" className="walk-chip" aria-label="Clear walking time" onClick={() => commit(null)}>
            <Footprints size={16} /> Within {minutes === 60 ? '1 hr' : minutes + ' min'} <X size={14} />
          </button>
        )}
        <Slider
          aria-label="Walking time in minutes"
          min={1}
          max={MAX_MINUTES}
          step={1}
          value={[minutes ?? 1]}
          onPointerCancel={() => setPreview(null)}
          onValueChange={([value]) => setPreview(value)}
          onValueCommit={([value]) => commit(value)}
        />
      </div>
      <SearchInput
        icon
        value={query}
        placeholder="Search places"
        aria-label="Search places"
        onFocus={() => setExpanded(true)}
        onChange={(e) => search(e.target.value)}
        onClear={() => search('')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results.length) {
            choose(results[0])
            e.currentTarget.blur()
          }
          if (e.key === 'Escape') {
            e.currentTarget.blur()
            collapsePhone()
          }
        }}
      />
      <button type="button" className="walk-count" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span aria-live="polite">
          {results.length.toLocaleString()} {results.length === 1 ? 'place' : 'places'}
          <span className="walk-scope"> {minutes === null ? 'in the network' : 'within reach'}</span>
        </span>
        {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button>
    </div>
  )

  return (
    <>
      <Map
        ref={setMap}
        essentials={false}
        styles={styles}
        theme="dark"
        center={center}
        zoom={14}
        minZoom={10}
        maxZoom={18}
        pitch={40}
        bearing={-16}
        loader="spinner"
        attributionControl={false}
        controls={<MapControls position="top-right" className="walk-zoom" showCompass />}
      >
        <MapTableBridge table={table} />
        <WalkLayers edges={network.edges} minutes={minutes} route={preview === null ? route : []} />
        {preview === null && !picking && (
          <PlacePins places={results} origin={center} selected={selected} onSelect={choose} />
        )}
        <MapTimeDrag
          origin={center}
          minutes={limit}
          label="Drag to set walking time"
          maxMinutes={MAX_MINUTES}
          onPreview={setPreview}
          onCommit={commit}
          renderLabel={(n) => (
            <span className="walk-tip">
              <Footprints size={18} />
              {n} min
            </span>
          )}
        >
          <span className="walk-dot" />
        </MapTimeDrag>
      </Map>
      <div className="walk-tools">
        <button onClick={() => setTilted(!tilted)} aria-label={tilted ? 'Switch to 2D' : 'Switch to 3D'}>
          {tilted ? '2D' : '3D'}
        </button>
        <button
          onClick={() => {
            choose()
            refocus()
          }}
          title="Recenter on start"
          aria-label="Recenter on start"
        >
          <Crosshair size={19} />
        </button>
        <button onClick={locate} title="Use my location" aria-label="Use my location">
          <LocateFixed size={19} />
        </button>
      </div>
      <MapSidebarShell
        className={`walk-panel ${expanded ? 'is-open' : ''}`}
        icon={Footprints}
        iconClassName="walk-emblem"
        title="Walking distance"
        subtitle={
          <button
            type="button"
            className="walk-start"
            title="Pick a starting point on the map"
            aria-pressed={picking}
            onClick={() => {
              setSelected(undefined)
              setPicking(!picking)
              setNotice('')
              collapsePhone()
            }}
          >
            <MapPin size={14} /> <span>{picking ? 'Cancel move' : origin.label}</span>
            <ChevronDown size={14} />
          </button>
        }
        actions={
          <div className="flex items-center gap-1">
            {expanded && table.button}
            <button
              className="walk-reset"
              type="button"
              title="Reset walk"
              aria-label="Reset walk"
              onClick={() => {
                moveTo(starts[city.id].lon, starts[city.id].lat, starts[city.id].label)
                commit(15)
                setTilted(true)
                setHint(true)
              }}
            >
              <RotateCcw size={17} />
            </button>
          </div>
        }
        headerClassName="walk-header"
        metadata={controls}
        scrollClassName="walk-results"
      >
        {expanded &&
          (results.length ? (
            <VirtualResultList
              key={query}
              items={results}
              getKey={(p) => p.id}
              estimateSize={54}
              label="Walking results"
            >
              {(place) => (
                <button className="walk-result" aria-pressed={place === selected} onClick={() => choose(place)}>
                  <PlaceIcon place={place} />
                  <span>{place.name}</span>
                  <strong>{place.minutes} min</strong>
                </button>
              )}
            </VirtualResultList>
          ) : (
            <p className="walk-empty">No matching places. Try another search or clear the time limit.</p>
          ))}
      </MapSidebarShell>
      {table.layout.bottomPane}
      {preview === null && (notice || picking || selected || hint) && (
        <div className="walk-notice" role="status">
          {notice ||
            (picking ? (
              <>
                <MapPin size={18} />
                Tap a street to set your start
              </>
            ) : selected ? (
              <>
                <PlaceIcon place={selected} />
                <span>
                  {selected.name} · {selected.minutes} min
                </span>
                <button onClick={() => moveTo(selected.lon, selected.lat, selected.name)}>Start here</button>
              </>
            ) : (
              <>
                <Hand size={18} />
                <span>Drag from the blue dot to set your walking time</span>
              </>
            ))}
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => {
              setNotice('')
              setHint(false)
              setPicking(false)
              setSelected(undefined)
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div className="walk-credit">
        <span>Est. {SPEED} km/h · </span>
        <span dangerouslySetInnerHTML={{ __html: city.attribution }} /> ·{' '}
        <a href="https://carto.com/attributions">CARTO</a>
      </div>
    </>
  )
}
