import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ExpressionSpecification, FilterSpecification, MapGeoJSONFeature, MapMouseEvent } from 'maplibre-gl'
import { MapPopup } from '@/components/ui/map-markers'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { TRIP_TILE_SOURCE } from './basemaps'
import { cameraImageUrl, type PlaceRecord } from './loaders'
import { loadPlaces, TILE_PLACES_ZOOM, type PlaceKind } from './places'
import { ORDER, useTextLayer } from './TripMapLayers'

export interface PickedPlace extends PlaceRecord {
  kind: PlaceKind
}

const ICON_SIZE = 44
/** The kind's icon on a disc of its colour, as the picture MapLibre draws for each place. */
async function discImage(svg: SVGElement, color: string): Promise<ImageData> {
  const copy = svg.cloneNode(true) as SVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('stroke', '#ffffff')
  copy.setAttribute('width', '24')
  copy.setAttribute('height', '24')
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent(copy.outerHTML)}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = ICON_SIZE
  const context = canvas.getContext('2d')!
  context.beginPath()
  context.arc(ICON_SIZE / 2, ICON_SIZE / 2, ICON_SIZE / 2 - 2, 0, Math.PI * 2)
  context.fillStyle = color
  context.fill()
  context.lineWidth = 2.5
  context.strokeStyle = 'rgba(255,255,255,0.9)'
  context.stroke()
  context.drawImage(image, 10, 10, 24, 24)
  return context.getImageData(0, 0, ICON_SIZE, ICON_SIZE)
}

/** Every place of one kind: icons with names, gathered into counted discs where they crowd. */
export function PlacesLayer({
  kind,
  pins,
  dark,
  onPick,
}: {
  kind: PlaceKind
  /** The places to draw for the pinned kind, which this browser holds. */
  pins: readonly PlaceRecord[]
  dark: boolean
  onPick?: (place: PickedPlace) => void
}) {
  const { map, isLoaded } = useMap()
  const [read, setRead] = useState<readonly PlaceRecord[]>([])
  const host = useRef<HTMLSpanElement>(null)
  const image = `trip-place-${kind.id}`
  const Icon = kind.icon

  useEffect(() => {
    let active = true
    loadPlaces(kind).then(
      (places) => active && setRead(places),
      () => {},
    )
    return () => {
      active = false
    }
  }, [kind])

  useEffect(() => {
    const svg = host.current?.querySelector('svg')
    if (!map || !isLoaded || !svg) return
    let active = true
    let data: ImageData | undefined
    const add = () => {
      if (active && data && !map.hasImage(image)) addSymbolImage(map, { id: image, image: data, pixelRatio: 2 })
    }
    discImage(svg, kind.color).then(
      (made) => {
        data = made
        add()
      },
      () => {},
    )
    // A change of basemap drops the images with the style.
    map.on('styleimagemissing', add)
    return () => {
      active = false
      map.off('styleimagemissing', add)
    }
  }, [map, isLoaded, image, kind.color])

  const places = kind.id === 'pinned' ? pins : read
  const data = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: places.map(({ longitude, latitude, ...properties }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
        properties: { ...properties, longitude, latitude },
      })),
    }),
    [places],
  )
  const id = `trip-places-${kind.id}`
  const layout = {
    'icon-image': image,
    'icon-allow-overlap': true,
    'text-font': ['Noto Sans Bold'],
    'text-optional': true,
    'text-max-width': 9,
  }
  const paint = {
    'text-color': dark ? '#f4f4f5' : '#18181b',
    'text-halo-color': dark ? '#0b0e12' : '#ffffff',
    'text-halo-width': 1.4,
  }
  const clustered: ExpressionSpecification = ['has', 'point_count']
  useTextLayer(
    kind.tileClasses ? null : map,
    isLoaded,
    id,
    ORDER.places,
    data,
    (source) => ({
      id,
      type: 'symbol',
      source,
      layout: {
        ...layout,
        'icon-size': ['case', clustered, 0.8, 1] as never,
        'text-field': ['case', clustered, ['to-string', ['get', 'point_count_abbreviated']], ['get', 'name']] as never,
        'text-size': 11,
        'text-anchor': 'left',
        'text-justify': 'left',
        'text-offset': [1.1, 0],
      },
      paint: paint as never,
    }),
    { radius: 34, maxZoom: 11 },
  )

  // Kinds the basemap's own tiles carry: another layer over the same source, nothing more to load.
  useEffect(() => {
    if (!map || !isLoaded || !kind.tileClasses) return
    const classes = kind.tileClasses
    let leave = () => {}
    const add = () => {
      if (map.getLayer(id) || !map.getSource(TRIP_TILE_SOURCE)) return
      map.addLayer({
        id,
        type: 'symbol',
        source: TRIP_TILE_SOURCE,
        'source-layer': 'poi',
        minzoom: TILE_PLACES_ZOOM,
        filter: [
          'any',
          ['in', ['get', 'class'], ['literal', classes]],
          ['in', ['get', 'subclass'], ['literal', classes]],
        ] as FilterSpecification,
        layout: {
          ...layout,
          'icon-allow-overlap': false,
          'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name'], ''],
          'text-size': 11,
          'text-anchor': 'left',
          'text-justify': 'left',
          'text-offset': [1.1, 0],
        } as never,
        paint: paint as never,
      })
      leave = registerMapLayerOrder(map, [id], ORDER.places)
    }
    add()
    map.on('styledata', add)
    return () => {
      map.off('styledata', add)
      leave()
      try {
        if (map.getLayer(id)) map.removeLayer(id)
      } catch {
        // The style went first.
      }
    }
    // The layer is built once for its kind and theme; `layout` and `paint` follow from them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, isLoaded, kind, id, dark])

  const pick = useRef(onPick)
  useEffect(() => {
    pick.current = onPick
  })
  const interactive = onPick !== undefined
  useEffect(() => {
    if (!map || !isLoaded || !interactive) return
    const click = async (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = event.features?.[0]
      if (!feature || feature.geometry.type !== 'Point') return
      const [longitude, latitude] = feature.geometry.coordinates
      if (feature.properties.cluster) {
        const source = map.getSource(id) as import('maplibre-gl').GeoJSONSource | undefined
        const zoom = await source?.getClusterExpansionZoom(feature.properties.cluster_id)
        if (zoom !== undefined) map.easeTo({ center: [longitude, latitude], zoom: Math.min(zoom + 0.4, 15) })
        return
      }
      const { name, detail, camera, subclass } = feature.properties
      pick.current?.({
        id: String(feature.properties.id ?? `${longitude.toFixed(5)},${latitude.toFixed(5)}`),
        name: String(name || kind.label),
        detail: String(detail ?? subclass ?? '').replace(/_/g, ' '),
        longitude,
        latitude,
        ...(camera ? { camera: Number(camera) } : {}),
        kind,
      })
    }
    const over = () => (map.getCanvas().style.cursor = 'pointer')
    const out = () => (map.getCanvas().style.cursor = '')
    map.on('click', id, click)
    map.on('mouseenter', id, over)
    map.on('mouseleave', id, out)
    return () => {
      map.off('click', id, click)
      map.off('mouseenter', id, over)
      map.off('mouseleave', id, out)
      out()
    }
  }, [map, isLoaded, id, kind, interactive])

  return (
    <span ref={host} hidden>
      <Icon />
    </span>
  )
}

/** What is known of a place, a camera's latest picture, and what can be done with it. */
export function PlaceCard({
  place,
  pinned,
  onPin,
  onAdd,
  onClose,
}: {
  place: PickedPlace
  pinned: boolean
  onPin: () => void
  onAdd: () => void
  onClose: () => void
}) {
  // One picture a minute at most: the same address inside it is the browser's own copy.
  const [minute] = useState(() => Math.floor(Date.now() / 60_000))
  const [failed, setFailed] = useState(false)
  return (
    <MapPopup longitude={place.longitude} latitude={place.latitude} onClose={onClose} closeOnClick className="w-72 p-3">
      <MapPopupCard
        eyebrow={place.kind.label}
        title={place.name}
        subtitle={place.detail || undefined}
        onClose={onClose}
        footerActions={[
          { label: 'Add to trip', onClick: onAdd, primary: true },
          { label: pinned ? 'Unpin' : 'Pin', onClick: onPin },
        ]}
      >
        {place.camera !== undefined &&
          (failed ? (
            <p className="text-muted-foreground">No picture from this camera right now.</p>
          ) : (
            <img
              src={`${cameraImageUrl(place.camera)}?t=${minute}`}
              alt={`Latest picture from ${place.name}`}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="aspect-[4/3] w-full rounded-md bg-muted object-cover"
            />
          ))}
      </MapPopupCard>
    </MapPopup>
  )
}

/** The map's edges in degrees, for counting the places in view. */
export function ViewBounds({
  onChange,
}: {
  onChange: (bounds: [number, number, number, number], zoom: number) => void
}) {
  const { map, isLoaded } = useMap()
  const report = useCallback(() => {
    if (!map) return
    const b = map.getBounds()
    onChange([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom())
  }, [map, onChange])
  useEffect(() => {
    if (!map || !isLoaded) return
    report()
    map.on('moveend', report)
    return () => {
      map.off('moveend', report)
    }
  }, [map, isLoaded, report])
  return null
}
