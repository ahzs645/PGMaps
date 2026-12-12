import { geographicPoint } from '@/maps/project-story/editorial/adapters/arcgisWebMap'
import { publicPath } from '../offline/versions'
import type { NativeEditorialDocument, Media, Diagram, Category } from '@pgmaps/geo-toolkit/stories/model/types'
import type { ProjectStoryPlaceDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import type { Chapter } from '@/lib/mapApps/projectScene'
import type { Reader } from '../maps/source'
import type { Book, Package } from './book'

export type StoryItem =
  | { type: 'image' | 'video'; src: string; label: string; credit?: string }
  | { type: 'diagram'; diagram: Diagram; label: string; stepId?: string; categories: Category[] }
function mediaPath(path?: string): path is string {
  return (
    !!path && publicPath(path) && /^\/data\/story-documents\/[a-z0-9-]+\/.+\.(?:svg|png|webp|jpe?g|mp4)$/i.test(path)
  )
}
type Option = { label: string; scene: Chapter }
const name = (id: string) => id.replace(/-/g, ' ').replace(/^./, (s) => s.toUpperCase())

// Keep the catalogue's chapter order and original guide. The linked document supplies the optional map views.
function editorial(book: Book, d: NativeEditorialDocument): Book {
  if (d.schema !== 'pgmaps-editorial-v1' || d.chapters.length !== book.scenes.length)
    throw Error('Unknown document revision.')
  const places: ProjectStoryPlaceDef[] = []
  const layers = Object.values(d.maps).flatMap((m) =>
    m.layers.map((l) => ({ ...l, attribution: l.attribution ?? m.attribution })),
  )
  const items = d.chapters.map((): StoryItem[] => [])
  const options = d.chapters.map((c, i) => {
    const choices: Option[] = []
    const add = (id: string, label = name(id), pin?: string) => {
      const view = d.views[id]
      if (!view || !d.maps[view.mapId]) throw Error('Unknown map view.')
      choices.push({ label, scene: { ...book.scenes[i], ...view, placeIds: pin ? [pin] : [] } })
    }
    function media(m: Media) {
      if (m.type === 'image' && mediaPath(m.src))
        items[i].push({ type: 'image', src: m.src, label: m.caption || m.alt, credit: m.credit })
      if (m.type === 'diagram' && d.diagrams[m.diagramId]) {
        const diagram = d.diagrams[m.diagramId]
        items[i].push({ type: 'diagram', label: diagram.title, categories: d.categories, diagram, stepId: m.stepId })
      }
      if (m.type === 'map') add(m.viewId)
      if (m.type === 'comparison') {
        add(m.leftViewId, m.leftLabel)
        add(m.rightViewId, m.rightLabel)
      }
    }
    for (const b of c.blocks) {
      if (b.type === 'sidecar') for (const step of b.steps) media(step.media)
      if (b.type === 'tour')
        for (const stop of b.stops) {
          media(stop.media)
          const id = b.id + '-' + stop.id
          places.push({ id, label: stop.label, coordinates: stop.coordinates, note: stop.media.caption })
          add(stop.viewId, stop.label, id)
        }
      if (b.type === 'carousel') b.items.forEach(media)
      if (b.type === 'map' || b.type === 'comparison' || b.type === 'diagram' || b.type === 'image') media(b)
    }
    return choices
  })
  return {
    ...book,
    options,
    media: items,
    workspace: { ...book.workspace, places, layers },
    layers: layers.map((l) => ({ id: l.id, label: name(l.id) })),
    notice:
      'Map steps and tour stops from the published document. Open the web story for the complete text and original layout.',
  }
}

type TourDocument = {
  root: string
  resources: Record<
    string,
    {
      data: {
        url?: string
        webmapUrl?: string
        center?: unknown
        zoom?: number
        mapLayers?: { id: string; visible: boolean }[]
      }
    }
  >
  nodes: Record<
    string,
    {
      type: string
      children?: string[]
      data?: {
        links?: { nodeId: string }[]
        text?: string
        map?: string
        caption?: string
        image?: string
        video?: string
        attribution?: string
        contents?: Record<string, string>
        places?: { featureId: string; title?: string; media?: string }[]
        geometries?: Record<string, { nodes: { long: number; lat: number }[] }>
      }
    }
  >
}
function tours(book: Book, d: TourDocument, delivery: Map<string, string>): Book {
  const ids = d.nodes[d.root].children ?? []
  const headings = ids.flatMap((id) => d.nodes[id]?.data?.links ?? []).map((link) => link.nodeId)
  if (!headings.length) throw Error('Missing tour navigation.')
  const places: ProjectStoryPlaceDef[] = []
  const options = book.scenes.map((): Option[] => [])
  const items = book.scenes.map((): StoryItem[] => [])
  const overlays = book.scenes.map((): Option[] => [])
  const layers: Book['workspace']['layers'] = []
  const seen = new Set<string>()
  function visit(id: string, i: number, comparison = false) {
    if (!items[i] || seen.has(id)) return
    seen.add(id)
    const node = d.nodes[id],
      data = node?.data
    if (!node) return
    const media = data?.image || data?.video
    if (media) {
      const src = delivery.get(media) ?? d.resources[media]?.data.url
      if (mediaPath(src))
        items[i].push({
          type: data?.video ? 'video' : 'image',
          src,
          label: data?.caption || book.scenes[i].label,
          credit: data?.attribution || 'IPR Prague',
        })
    }
    if (node.type === 'webmap' && data?.map) {
      const r = d.resources[data.map]?.data
      const center = geographicPoint(r?.center)
      if (center && r?.webmapUrl && publicPath(r.webmapUrl)) {
        const layerId = 'map-' + id
        const label = (data.caption || name(id)).replace(/^UAP_(Storymapa_)?/i, '').replace(/_/g, ' ')
        layers.push({
          id: layerId,
          data: r.webmapUrl,
          webMap: r.mapLayers ?? [],
          idProperty: 'OBJECTID',
          labelProperty: 'name',
          fillColor: '#2563eb',
          fillOpacity: 1,
          lineColor: '#334155',
          lineWidth: 0,
          lineOpacity: 0,
          attribution: 'IPR Prague',
        })
        overlays[i].push({
          label,
          scene: {
            ...book.scenes[i],
            visibleLayerIds: [layerId],
            placeIds: [],
            camera: { center, zoom: comparison ? 15 : Math.max(1, (r.zoom ?? 12) - 1) },
          },
        })
      }
    }
    for (const child of node.children ?? []) visit(child, i)
    for (const child of Object.values(data?.contents ?? {})) visit(child, i, node.type === 'swipe')
    for (const stop of data?.places ?? []) if (stop.media) visit(stop.media, i)
  }
  let index = -1,
    trip = 0
  for (const id of ids) {
    const heading = headings.indexOf(id)
    if (heading >= 0) index = heading
    visit(id, Math.max(0, index))
    const node = d.nodes[id],
      data = node?.data
    if (!options[index] || node?.type !== 'tour' || !data?.map) continue
    trip++
    const geometries = d.nodes[data.map]?.data?.geometries
    for (const [i, stop] of (data.places ?? []).entries()) {
      const point = geometries?.[stop.featureId]?.nodes[0]
      if (!point || !Number.isFinite(point.long) || !Number.isFinite(point.lat)) continue
      const title = stop.title && d.nodes[stop.title]?.data?.text?.trim()
      const label = title || 'Tour ' + trip + ' · Stop ' + (i + 1)
      const coordinates: [number, number] = [point.long, point.lat]
      places.push({ id: stop.featureId, label, coordinates })
      options[index].push({
        label,
        scene: { ...book.scenes[index], placeIds: [stop.featureId], camera: { center: coordinates, zoom: 15 } },
      })
    }
  }
  for (const [i, list] of options.entries()) {
    if (list.length)
      list.unshift({
        label: 'All stops in this chapter',
        scene: { ...book.scenes[i], placeIds: list.flatMap((v) => v.scene.placeIds ?? []) },
      })
  }
  for (const [i, list] of options.entries()) list.push(...overlays[i])
  if (!places.length) throw Error('Missing tour locations.')
  return {
    ...book,
    options,
    media: items,
    layers: overlays.flat().map((o) => ({ id: o.scene.visibleLayerIds[0], label: o.label })),
    workspace: { ...book.workspace, places, layers },
    notice: 'Tours and ArcGIS maps · IPR Prague. Load features again after moving outside the selected area.',
  }
}

export async function linkedBook(r: Reader, p: Package, book: Book | undefined) {
  const doc = p.workspace?.type === 'story-map' ? p.workspace.document : undefined
  if (!book || !doc || !/^\/data\/story-documents\/[a-z0-9-]+\/story\.json$/.test(doc.data)) return book
  try {
    if (doc.schema === 'pgmaps-editorial-v1') return editorial(book, await r.json(doc.data))
    if (doc.schema === 'arcgis-story-document-v1') {
      const d = await r.json<TourDocument>(doc.data)
      const delivery = new Map<string, string>()
      try {
        const m = await r.json<{ media: { resource: string; url: string }[] }>(
          doc.data.replace('story.json', 'delivery.json'),
        )
        for (const row of m.media) if (mediaPath(row.url)) delivery.set(row.resource, row.url)
      } catch (e) {
        if (r.signal.aborted) throw e
      }
      return tours(book, d, delivery)
    }
  } catch (e) {
    if (r.signal.aborted) throw e
    return {
      ...book,
      notice: 'The linked maps could not be read. Reopen this guide to retry, or view the full web story.',
    }
  }
  return book
}
