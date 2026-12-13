import { useEffect, useMemo } from 'react'
import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { visibleAreaAtom } from '../state/projectBasemap'
import { PhotoMarkup } from '@/components/field-notes/PhotoMarkup'
import { MapSketchDraft } from '@/components/ui/map-sketch'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { Button } from '@/components/ui/button'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { sketchPolygon, type LngLat } from '@/lib/geo/mapSketch'
import { validLocation, maxPoints, previewLimit } from '@/lib/fieldNotes/notebook'
import { snapVertex } from '@/lib/fieldNotes/geometry'
import { arrowHead } from '@/lib/fieldNotes/markup'
import { photoPointAtom, cameraAtom, jumpAtom, draftAtom, frameAtom, notebookAtom } from '../state/fieldNotes'

export function FieldNotesLayer() {
  const pick = useAtomValue(photoPointAtom),
    clearPick = useAtomSet(photoPointAtom)
  const notes = useAtomValue(notebookAtom)
  const draft = useAtomValue(draftAtom)
  const setDraft = useAtomSet(draftAtom)
  const frame = useAtomValue(frameAtom)
  const { map, isLoaded } = useMap()
  const visible = useAtomSet(visibleAreaAtom)
  const setCamera = useAtomSet(cameraAtom)
  const jump = useAtomValue(jumpAtom),
    setJump = useAtomSet(jumpAtom)
  useEffect(() => {
    if (!map || !isLoaded) return
    function remember() {
      if (map) {
        const { lng, lat } = map.getCenter()
        const b = map.getBounds()
        visible([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])
        setCamera({ lng, lat, z: map.getZoom() })
      }
    }
    remember()
    map.on('moveend', remember)
    return () => {
      map.off('moveend', remember)
    }
  }, [map, isLoaded, setCamera, visible])
  useEffect(() => {
    if (!map || !isLoaded || !jump) return
    map.jumpTo({ center: [jump.lng, jump.lat], zoom: jump.z })
    setJump(null)
  }, [map, isLoaded, jump, setJump])
  useEffect(() => {
    if (!frame || !map || !isLoaded) return
    map.fitBounds(frame, { padding: 64, maxZoom: 17, duration: 350 })
  }, [frame, map, isLoaded])
  const current = draft?.item
  const currentId = current?.id
  const shape = current?.kind === 'polygon' ? 'polygon' : 'line'
  const drawing = draft?.drawing
  // DOM markers, including the Food rings, otherwise consume taps before the
  // sketch sees them. Restore marker interaction as soon as placement ends.
  useEffect(() => {
    if (!drawing || !map) return
    const container = map.getCanvasContainer()
    container.classList.add('placing-field-vertex')
    return () => container.classList.remove('placing-field-vertex')
  }, [map, drawing])
  // Notes and photo strokes change while typing. Only geometry and the photo flag affect MapLibre.
  const visibleId = drawing ? undefined : currentId
  const coords = drawing ? undefined : current?.points
  const kind = current?.kind
  const photo = !!current?.image
  const color = current?.color,
    arrow = current?.arrow
  const data = useMemo(() => {
    const points: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const lines: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const areas: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    for (const item of [
      ...notes.filter((v) => v.id !== currentId),
      ...(visibleId && coords && kind ? [{ id: visibleId, kind, points: coords, image: photo, color, arrow }] : []),
    ]) {
      const properties = { id: item.id, photo: !!item.image, color: item.color ?? '#007c76' }
      const base = { type: 'Feature' as const, properties }
      if (item.kind === 'point')
        points.features.push({ ...base, geometry: { type: 'Point', coordinates: item.points[0] } })
      else if (item.kind === 'polygon') {
        const geometry = sketchPolygon(item.points)
        if (geometry) areas.features.push({ ...base, geometry })
      } else if (item.points.length >= 2) {
        lines.features.push({ ...base, geometry: { type: 'LineString', coordinates: item.points } })
        const head = item.arrow ? arrowHead(item.points) : null
        if (head) lines.features.push({ ...base, geometry: { type: 'LineString', coordinates: head } })
      }
    }
    return { points, lines, areas }
  }, [notes, visibleId, coords, kind, photo, currentId, color, arrow])
  const shared = {
    selectedId: currentId,
    selectionColor: '#de5b13',
    onFeatureClick: draft
      ? undefined
      : (id: string) => {
          const item = notes.find((n) => n.id === id)
          if (item) setDraft({ item, drawing: false })
        },
  }
  function add(p: LngLat) {
    setDraft((d) => {
      if (!d || !d.drawing || !validLocation(p) || (d.vertex === undefined && d.item.points.length >= maxPoints))
        return d
      const point = d.item.kind === 'point'
      const location = d.snap
        ? snapVertex(
            p,
            notes.filter((n) => n.id !== d.item.id),
          )
        : p
      return {
        ...d,
        vertex: undefined,
        snapped: location !== p,
        drawing: !point && d.vertex === undefined,
        item: {
          ...d.item,
          points:
            d.vertex === undefined
              ? [...d.item.points, location]
              : d.item.points.map((v, i) => (i === d.vertex ? location : v)),
          ...(point ? { source: 'map', accuracyM: undefined } : {}),
        },
      }
    })
  }
  return (
    <>
      <MapFillLayer
        {...shared}
        data={data.areas}
        pickPriority={1}
        fillColor={['get', 'color']}
        fillOpacity={0.22}
        lineColor={['get', 'color']}
        lineWidth={3}
      />
      <MapLineLayer {...shared} data={data.lines} color={['get', 'color']} width={4} pickPriority={2} />
      <MapCircleLayer
        {...shared}
        data={data.points}
        color={['get', 'color']}
        radius={['case', ['get', 'photo'], 10, 7]}
        strokeWidth={2.5}
        pickPriority={3}
      />
      {pick && !drawing && (
        <MapMarker longitude={pick[0]} latitude={pick[1]} anchor="center">
          <MarkerContent>
            <button
              className="size-5 cursor-pointer rounded-full border-2 border-white bg-rose-600 shadow-md ring-1 ring-black/40"
              type="button"
              title="Estimated photo location · Dismiss"
              aria-label="Dismiss photo location"
              onClick={(e) => {
                e.stopPropagation()
                clearPick(null)
              }}
            />
          </MarkerContent>
        </MapMarker>
      )}
      {!draft &&
        notes
          .filter((n) => n.image)
          .slice(0, previewLimit)
          .map((n) => (
            <MapMarker key={n.id} longitude={n.points[0][0]} latitude={n.points[0][1]} anchor="bottom" offset={[0, -8]}>
              <MarkerContent>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-11 overflow-hidden border-2 p-0 shadow-md"
                  aria-label={'Open photo for ' + (n.title || n.caption || n.kind)}
                  onClick={(e) => {
                    e.stopPropagation()
                    setDraft({ item: n, drawing: false })
                  }}
                >
                  {n.image && n.ink?.length ? (
                    <PhotoMarkup image={n.image} ink={n.ink} height={40} />
                  ) : (
                    <img src={n.image} alt="" loading="lazy" className="size-full object-cover" />
                  )}
                </Button>
              </MarkerContent>
            </MapMarker>
          ))}
      {current && drawing && draft?.vertex !== undefined && current.points[draft.vertex] && (
        <MapMarker
          longitude={current.points[draft.vertex][0]}
          latitude={current.points[draft.vertex][1]}
          anchor="center"
        >
          <MarkerContent>
            <span className="flex size-6 items-center justify-center rounded-full border-2 border-background bg-primary text-xs font-bold text-primary-foreground">
              {draft.vertex + 1}
            </span>
          </MarkerContent>
        </MapMarker>
      )}
      {current && drawing && (
        <MapSketchDraft
          shape={shape}
          points={current.points}
          onAdd={add}
          onFinish={() =>
            setDraft((d) => (d && d.item.kind !== 'point' ? { ...d, drawing: false, vertex: undefined } : d))
          }
          onRemoveLast={() =>
            setDraft((d) =>
              d ? { ...d, vertex: undefined, item: { ...d.item, points: d.item.points.slice(0, -1) } } : null,
            )
          }
        />
      )}
    </>
  )
}
