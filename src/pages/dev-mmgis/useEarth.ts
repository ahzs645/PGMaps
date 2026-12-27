import { useCallback, useEffect, useMemo, useState } from 'react'
import type * as MapLibreGL from 'maplibre-gl'
import { indexDocument, extent, subtree, type Book, type Place, type Options } from '@/lib/earth/document'
import { MAX_IMPORT, readArchive, type Archive } from '@/lib/earth/archive'
import { edit } from '@/lib/earth/edit'
import { inRegion, type Region } from '@/lib/earth/presentation'
import { toPose, type View, type EarthPose } from '@/lib/earth/time'
import type { Xml } from '@/lib/earth/xml'

type Session = { key: string; archive: Archive; remote: Map<string, Archive> }
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export function cameraPose(map: MapLibreGL.Map, view: View): EarthPose {
  const pitch = Math.min(view.pitch, map.getMaxPitch())
  const position = { ...view, pitch }
  if (view.eye) {
    const ground = map.queryTerrainElevation([view.lng, view.lat]) ?? 0
    const altitude = view.range + (view.altitudeMode === 'absolute' ? 0 : ground)
    const next = map.calculateCameraOptionsFromCameraLngLatAltRotation(
      [view.lng, view.lat],
      altitude,
      view.bearing,
      pitch,
      view.roll,
    )
    if (next.center && next.zoom !== undefined && Number.isFinite(next.zoom)) {
      const { lng, lat } = next.center as MapLibreGL.LngLat
      if (Number.isFinite(lng) && Number.isFinite(lat))
        return { lng, lat, zoom: next.zoom, pitch, bearing: view.bearing, roll: view.roll }
    }
  }
  return toPose(position, map.getContainer().clientHeight)
}

export function focusEarth(map: MapLibreGL.Map | null, book: Book, node?: Place) {
  if (!map) return
  const view = (node ?? book.places[0])?.view
  if (view) {
    const p = cameraPose(map, view)
    map.easeTo({
      center: [p.lng, p.lat],
      pitch: Math.min(p.pitch, map.getMaxPitch()),
      bearing: p.bearing,
      roll: p.roll,
      zoom: p.zoom,
      duration: 600,
    })
    return
  }
  const bounds = extent(subtree(book, node))
  if (bounds) map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 500 })
}

export function useEarth(map: MapLibreGL.Map | null, onError: (message: string) => void) {
  const [sessions, setSessions] = useState<Session[]>([])
  const [key, setKey] = useState('')
  const [selection, select] = useState('')
  const [part, setPart] = useState<number>()
  const [at, setAt] = useState<number>()
  const [preview, setPreview] = useState<Options['preview']>()
  const [revision, refresh] = useState(0)
  const session = sessions.find((s) => s.key === key)
  const inView = useCallback(
    (box: Region) => {
      if (!map) return false
      const b = map.getBounds()
      return inRegion(box, { west: b.getWest(), east: b.getEast(), north: b.getNorth(), south: b.getSouth() }, (c) =>
        map.project(c),
      )
    },
    [map],
  )
  const { book, error } = useMemo(() => {
    if (!session) return {}
    try {
      return { book: indexDocument(session.archive, { inView, remote: session.remote, preview }) }
    } catch (e) {
      return { error: errorText(e) }
    }
    // MapLibre's projection and bounds are mutable. Update only at the end of a gesture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, inView, revision, preview])
  const regions = book?.hasRegions
  useEffect(() => {
    if (!map || !regions) return
    const move = () => refresh((i) => i + 1)
    map.on('moveend', move)
    map.on('resize', move)
    return () => {
      map.off('moveend', move)
      map.off('resize', move)
    }
  }, [map, regions])
  const activate = useCallback((key: string) => {
    setKey(key)
    setPreview(undefined)
    select('')
    setPart(undefined)
    setAt(undefined)
  }, [])
  const open = useCallback(
    (archive: Archive) => {
      const initial = indexDocument(archive, { inView })
      const key = crypto.randomUUID()
      setSessions((all) => [...all, { key, archive, remote: new Map() }])
      activate(key)
      focusEarth(map, initial)
    },
    [activate, inView, map],
  )
  const load = useCallback(
    async (file: File) => {
      if (file.size > MAX_IMPORT) throw Error('KML and KMZ imports are limited to 64 MiB.')
      open(await readArchive(file.name, new Uint8Array(await file.arrayBuffer())))
    },
    [open],
  )
  function update(next: Archive) {
    indexDocument(next, { inView })
    setSessions((all) => all.map((s) => (s === session ? { ...s, archive: next } : s)))
  }
  function save(node: Place | undefined, change: (el: Xml) => void) {
    if (!session) return
    try {
      update(edit(session.archive, node, change))
    } catch (e) {
      onError(errorText(e))
    }
  }
  function remote(id: string, archive?: Archive) {
    setSessions((all) =>
      all.map((s) => {
        if (s.key !== key) return s
        const remote = new Map(s.remote)
        if (archive) remote.set(id, archive)
        else remote.delete(id)
        return { ...s, remote }
      }),
    )
  }
  function close() {
    const rest = sessions.filter((s) => s !== session)
    setSessions(rest)
    activate(rest.at(-1)?.key ?? '')
  }
  function pick(id: string) {
    select(id)
    setPart(undefined)
  }
  return {
    map,
    sessions,
    session,
    activate,
    load,
    open,
    close,
    book,
    error,
    onError,
    selected: book?.lookup.get(selection),
    pick,
    part,
    setPart,
    save,
    update,
    at,
    setAt,
    remote,
    setPreview,
    inView,
  }
}
export type Earth = ReturnType<typeof useEarth>
