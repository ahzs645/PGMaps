import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type * as MapLibreGL from 'maplibre-gl'
import { addSymbolImage, type SymbolImage } from '@/lib/mapSheet/mapSymbols'
import { useMap } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer, MapCircleLayer, MapImageLayer } from '@/components/ui/map-layers'
import { visibleAt, type Book, type Place } from '@/lib/earth/document'
import { imageBlob, imageMime } from '@/lib/earth/archive'
import { overlayOpacity, screenStyle } from '@/lib/earth/presentation'

export function usePicture(bytes?: Uint8Array) {
  const [image, setImage] = useState<{ bytes: Uint8Array; url: string }>()
  useEffect(() => {
    const blob = imageBlob(bytes)
    if (!blob || !bytes) return
    const url = URL.createObjectURL(blob)
    const picture = new Image()
    picture.onload = () => setImage({ bytes, url })
    picture.src = url
    return () => {
      picture.onload = null
      URL.revokeObjectURL(url)
    }
  }, [bytes])
  return image?.bytes === bytes ? image?.url : undefined
}

function Overlay({ node, visible }: { node: Place; visible: boolean }) {
  const { map } = useMap()
  const url = usePicture(node.archive.files.get(node.asset!))
  if (!url || !map) return null
  if (node.corners)
    return (
      <MapImageLayer
        url={url}
        coordinates={node.corners}
        opacity={overlayOpacity(node.el)}
        visible={visible}
        layerOrder={10 + node.order / 1000}
      />
    )
  if (node.kind === 'ScreenOverlay')
    return createPortal(
      <img
        alt={node.name}
        hidden={!visible}
        src={url}
        className="pointer-events-none absolute z-10 max-w-none"
        style={screenStyle(node.el)}
      />,
      map.getContainer(),
    )
  return null
}
function EarthModel({ node, onError }: { node: Place; onError: (message: string) => void }) {
  const { map, isLoaded } = useMap()
  const error = useRef(onError)
  useEffect(() => {
    error.current = onError
  }, [onError])
  useEffect(() => {
    if (!map || !isLoaded) return
    let live = true,
      cleanup: (() => void) | undefined
    void import('./earthModel')
      .then(({ mountModel }) => {
        if (live) cleanup = mountModel(map, node, (m) => error.current(m))
      })
      .catch(() => {
        if (live) error.current('Could not load the 3D model viewer.')
      })
    return () => {
      live = false
      cleanup?.()
    }
  }, [map, isLoaded, node])
  return null
}

function renderData(places: Place[]) {
  const icons = new Map<Uint8Array, string>()
  const points: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
  const polygons: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
  const lines: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
  for (const n of places) {
    const style = n.symbol
    const bytes = style.icon && n.asset ? n.archive.files.get(n.asset) : undefined
    if (bytes && imageMime(bytes) && !icons.has(bytes) && icons.size < 256) icons.set(bytes, 'earth-icon-' + icons.size)
    const icon = bytes ? icons.get(bytes) : undefined
    const properties = { ...style, id: n.id, name: n.name, icon: icon ?? '' }
    for (const { geometry } of n.parts) {
      const data = geometry.type === 'Point' ? points : geometry.type === 'Polygon' ? polygons : lines
      data.features.push({ type: 'Feature', geometry, properties })
    }
    if (n.model)
      points.features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: n.model.center }, properties })
  }
  return { points, lines, polygons, icons }
}

// MapLibre's symbol layer batches all labels and KMZ icons, including repeated point styles.
function Symbols({
  points,
  icons,
  filter,
  onPick,
}: Pick<ReturnType<typeof renderData>, 'points' | 'icons'> & {
  filter: MapLibreGL.FilterSpecification
  onPick?: (id: string) => void
}) {
  const { map, isLoaded } = useMap()
  const pick = useRef(onPick)
  useEffect(() => {
    pick.current = onPick
  }, [onPick])
  useEffect(() => {
    if (!map || !isLoaded || !points.features.length) return
    const id = 'earth-symbols'
    let live = true
    const added = new Map<string, SymbolImage>()
    const restore = ({ id }: { id: string }) => {
      const icon = added.get(id)
      if (icon && !map.hasImage(id)) addSymbolImage(map, icon)
    }
    map.on('styleimagemissing', restore)
    const click = (e: MapLibreGL.MapLayerMouseEvent) => {
      const key = e.features?.[0]?.properties?.id
      if (key) pick.current?.(key)
    }
    map.addSource(id, { type: 'geojson', data: points })
    map.addLayer({
      id,
      type: 'symbol',
      source: id,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': ['get', 'scale'],
        'icon-allow-overlap': true,
        ...(map.getStyle().glyphs
          ? {
              'text-field': ['get', 'name'] as MapLibreGL.ExpressionSpecification,
              'text-size': ['*', 12, ['get', 'labelScale']] as MapLibreGL.ExpressionSpecification,
              'text-offset': [0, 1.4] as [number, number],
              'text-optional': true,
              'icon-optional': true,
            }
          : {}),
      },
      paint: { 'text-color': ['get', 'label'], 'text-halo-color': 'white', 'text-halo-width': 1 },
    })
    map.on('click', id, click)
    for (const [bytes, key] of icons) {
      void createImageBitmap(imageBlob(bytes)!)
        .then((bitmap) => {
          if (live) {
            const canvas = document.createElement('canvas')
            const ratio = 96 / Math.max(bitmap.width, bitmap.height)
            canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
            canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
            added.set(key, { id: key, image: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: 3 })
            restore({ id: key })
          }
          bitmap.close()
        })
        .catch(() => {
          /* The point layer remains visible when an icon fails to decode. */
        })
    }
    return () => {
      live = false
      map.off('click', id, click)
      if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(id)) map.removeSource(id)
      map.off('styleimagemissing', restore)
      for (const key of added.keys()) if (map.hasImage(key)) map.removeImage(key)
    }
  }, [map, isLoaded, points, icons])
  useEffect(() => {
    if (isLoaded && map?.getLayer('earth-symbols')) map.setFilter('earth-symbols', filter)
  }, [map, isLoaded, filter, points])
  return null
}

export function EarthLayers({
  book,
  at,
  onPick,
  onError,
}: {
  book: Book
  at?: number
  onPick?: (id: string) => void
  onError: (message: string) => void
}) {
  const data = useMemo(() => renderData(book.places), [book])
  const filter = useMemo<MapLibreGL.ExpressionSpecification>(
    () => ['in', ['get', 'id'], ['literal', book.places.filter((n) => visibleAt(n, at)).map((n) => n.id)]],
    [book, at],
  )
  const common = { filter, layerOrder: 40, onFeatureClick: onPick, idProperty: 'id' }
  const images = book.places
    .filter((n) => n.active && n.asset && (n.corners || n.kind === 'ScreenOverlay'))
    .sort((a, b) => a.order - b.order)
  return (
    <>
      {images.map((n) => (
        <Overlay key={n.id} node={n} visible={visibleAt(n, at)} />
      ))}
      <MapFillLayer
        {...common}
        data={data.polygons}
        fillColor={['get', 'fill']}
        fillOpacity={1}
        lineOpacity={1}
        lineColor={['get', 'line']}
        lineWidth={['case', ['get', 'outline'], ['get', 'width'], 0]}
      />
      <MapLineLayer {...common} data={data.lines} color={['get', 'line']} width={['get', 'width']} opacity={1} />
      <MapCircleLayer
        {...common}
        data={data.points}
        color={['get', 'point']}
        radius={['*', 5, ['get', 'scale']]}
        opacity={1}
        strokeColor="#ffffff"
        strokeWidth={1}
      />
      <Symbols points={data.points} icons={data.icons} filter={filter} onPick={onPick} />
      {book.places
        .filter((n) => n.model && n.asset && visibleAt(n, at))
        .slice(0, 16)
        .map((n) => (
          <EarthModel key={n.id} node={n} onError={onError} />
        ))}
    </>
  )
}
