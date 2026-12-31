import { SHARE_FRAGMENT } from '@/lib/share/envelope'
import { useRef, useState } from 'react'
import type { MapRef } from '@/components/ui/map'
import {
  type Article,
  type Design,
  type EditorArea,
  type EditorMarker,
  type EditorPath,
  type Item,
  type LngLat,
  type Studio,
  type Theme,
  areaStyle,
  markerStyle,
  pathStyle,
  elements,
  kind,
  newArea,
  newMarker,
  newPath,
  removeItems,
} from './document'
import { areaOutline, centerOf, extent, validShape } from './geometry'
import { useDocument } from './storage'

export type Panel =
  | 'story'
  | 'colors'
  | 'markers'
  | 'paths'
  | 'areas'
  | 'layers'
  | 'items'
  | 'files'
  | 'share'
  | 'settings'
export type Draw = 'markers' | 'paths' | 'areas' | 'building' | 'focus' | 'inspect'
export function useMapEditor() {
  const [params] = useState(() => new URLSearchParams(location.search))
  const embed = params.has('embed')
  const [preview, changePreview] = useState(
    () => embed || params.has('view') || location.hash.startsWith(SHARE_FRAGMENT),
  )
  // Reader presentation changes stay local to that preview session.
  const [reader, setReader] = useState<{ size?: number; visible?: boolean }>({})
  const setPreview = (v: boolean) => {
    setReader({})
    changePreview(v)
  }
  const store = useDocument()
  const { doc: original, edit, notify } = store
  const doc = preview
    ? {
        ...original,
        meta: { ...original.meta, storySizePercent: reader.size ?? original.meta.storySizePercent },
        settings: { ...original.settings, showStory: reader.visible ?? original.settings.showStory },
      }
    : original
  const { studio: s } = doc
  const [panel, setPanel] = useState<Panel>('story')
  const [drawing, setDrawing] = useState<Draw | null>(null)
  const [selection, setSelection] = useState<string[]>([])
  const [active, setActive] = useState(0)
  const [points, setPoints] = useState<LngLat[]>([])
  const [outer, setOuter] = useState<LngLat[]>([])
  const [marker, setMarker] = useState(() => markerStyle.parse({}))
  const [path, setPath] = useState(() => pathStyle.parse({}))
  const [area, setArea] = useState(() => areaStyle.parse({}))
  const [inspected, setInspected] = useState<string[]>([])
  const mapRef = useRef<MapRef | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const items = elements(s)
  const selected = items.find((i) => i.id === selection[0])
  const index = Math.min(active, Math.max(0, s.articles.length - 1))
  const article = s.articles[index]
  function studio(update: (v: Studio) => Studio, group?: string) {
    edit((v) => ({ ...v, studio: update(v.studio) }), group)
  }
  function meta(p: Partial<Design['meta']>) {
    if (preview) return setReader((r) => ({ ...r, size: p.storySizePercent }))
    edit((v) => ({ ...v, meta: { ...v.meta, ...p } }), 'meta' + Object.keys(p).join())
  }
  function settings(p: Partial<Design['settings']>) {
    if (preview) return setReader((r) => ({ ...r, visible: p.showStory }))
    edit((v) => ({ ...v, settings: { ...v.settings, ...p } }), 'settings' + Object.keys(p).join())
  }
  function theme(p: Partial<Theme>) {
    edit((v) => ({ ...v, theme: { ...v.theme, ...p } }), 'theme' + Object.keys(p).join())
  }
  function write(a: Article, patch: Partial<Article>) {
    studio(
      (v) => ({ ...v, articles: v.articles.map((t) => (t.id === a.id ? { ...t, ...patch } : t)) }),
      a.id + Object.keys(patch).join(),
    )
  }
  function update(item: Item, patch: Partial<EditorMarker> | Partial<EditorArea> | Partial<EditorPath>, multi = false) {
    const ids = multi && selection.includes(item.id) ? selection : [item.id]
    const k = kind(item)
    studio(
      (v) => ({ ...v, [k]: v[k].map((m) => (ids.includes(m.id) ? { ...m, ...patch } : m)) }),
      ids.join() + Object.keys(patch).join(),
    )
  }
  function remove(ids = selection) {
    studio((v) => removeItems(v, new Set(ids)))
    setSelection([])
  }
  function focus(ids: string[]) {
    const map = mapRef.current
    if (!map) return
    const pts = items
      .filter((i) => ids.includes(i.id))
      .flatMap((i) => ('lngLat' in i ? [i.lngLat] : 'holes' in i ? areaOutline(i) : i.points))
    if (!pts.length) return
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450
    if (pts.length === 1) map.easeTo({ center: pts[0], duration })
    else
      map.fitBounds(extent(pts), {
        padding: Math.min(64, map.getContainer().clientWidth * 0.18, map.getContainer().clientHeight * 0.18),
        maxZoom: 16,
        duration,
      })
  }
  function cancel() {
    setDrawing(null)
    setPoints([])
    setOuter([])
  }
  function navigate(next: Panel) {
    cancel()
    setPanel(next)
    setSelection([])
  }
  function begin(mode: Draw) {
    cancel()
    setDrawing(mode)
    setSelection([])
  }
  function select(item: Item, add = false) {
    if (drawing) return
    if (add && !preview) {
      setSelection((v) => (v.includes(item.id) ? v.filter((k) => k !== item.id) : [...v, item.id]))
      return
    }
    setSelection([item.id])
    if (!preview) setPanel(kind(item))
    const a = s.articles.findIndex((v) => v.links.includes(item.id))
    if (a >= 0) setActive(a)
  }
  function add(item: Item) {
    const k = kind(item)
    studio((v) => ({ ...v, [k]: [...v[k], item] }))
    cancel()
    setPanel(k)
    setSelection([item.id])
  }
  function place(pos?: LngLat, style = marker) {
    const c = mapRef.current?.getCenter()
    add(newMarker(pos ?? (c ? [c.lng, c.lat] : doc.camera.center), style))
    setMarker(style)
  }
  function finish(last = points) {
    if (drawing === 'paths' && last.length >= 2) add(newPath(last, path))
    else if (drawing === 'areas') {
      if (area.type === 'polygon-hole' && !outer.length) {
        if (!validShape({ type: 'polygon', points: last, holes: [] })) {
          notify('Draw a simple outer ring with at least three corners.')
          return
        }
        setOuter(last)
        setPoints([])
        return
      }
      const shape = { ...area, points: outer.length ? outer : last, holes: outer.length ? [last] : [] }
      if (!validShape(shape)) {
        notify('Use distinct corners and keep the hole inside the outer ring.')
        return
      }
      add(newArea(shape.points, shape))
    }
  }
  function click(pos: LngLat) {
    const map = mapRef.current
    if (!drawing) {
      setSelection([])
      return
    }
    if (drawing === 'markers') place(pos)
    else if (drawing === 'building' || drawing === 'inspect') {
      if (!map) return
      const features = map.queryRenderedFeatures(map.project(pos))
      if (drawing === 'inspect') {
        setInspected([...new Set(features.map((f) => f.layer.id))])
        cancel()
        return
      }
      const b = features.find((f) => f.layer.id.includes('building') || f.sourceLayer === 'building')
      const geom = b?.geometry
      const rings =
        geom?.type === 'Polygon' ? geom.coordinates : geom?.type === 'MultiPolygon' ? geom.coordinates[0] : null
      if (!rings) {
        notify('Zoom in and select a visible building footprint.')
        return
      }
      const [outside, ...holes] = rings.map((r) => r.slice(0, -1).map(([x, y]): LngLat => [x, y]))
      add(
        newArea(outside, {
          ...area,
          type: holes.length ? 'polygon-hole' : 'polygon',
          holes,
          height: Math.min(10000, Math.max(0, Number(b?.properties?.render_height || b?.properties?.height) || 0)),
          label: 'Building',
        }),
      )
    } else {
      const next = [...points, pos]
      if (next.length === 2 && drawing === 'focus') {
        const box = extent(next)
        if (box[0][0] === box[1][0] || box[0][1] === box[1][1]) {
          notify('Choose the opposite corner.')
          return
        }
        settings({ focus: box })
        cancel()
      } else if (next.length === 2 && drawing === 'areas' && !area.type.startsWith('polygon')) finish(next)
      else setPoints(next)
    }
  }
  function go(i: number, move = true) {
    const a = s.articles[i]
    if (!a && i !== s.articles.length) return
    setActive(i)
    setSelection([])
    if (move && a) focus(a.links)
  }
  function open(d: Design) {
    navigate('story')
    setActive(0)
    store.open(d)
    mapRef.current?.jumpTo(d.camera)
  }
  const current = selected ? centerOf(selected) : doc.camera.center
  return {
    ...store,
    doc,
    editSelection: () => {
      if (selected) setPanel(kind(selected))
    },
    open,
    stageRef,
    mapRef,
    items,
    panel,
    navigate,
    drawing,
    cancel,
    begin,
    points,
    outer,
    setPoints,
    finish,
    click,
    marker,
    setMarker,
    path,
    setPath,
    area,
    setArea,
    place,
    selection,
    selected,
    select,
    setSelection,
    remove,
    update,
    write,
    studio,
    settings,
    theme,
    meta,
    current,
    index,
    article,
    go,
    focus,
    inspected,
    preview,
    embed,
    params,
    setPreview,
  }
}
export type MapEditorController = ReturnType<typeof useMapEditor>
