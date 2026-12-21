import { authoredCamera } from '@/maps/project-story/editorial/adapters/arcgisWebMap'
import { importedCopy, storyWords, type StoryRun } from './storyCopy'
import { publicPath } from '../offline/versions'
import type {
  NativeEditorialDocument,
  Media,
  Diagram,
  Category,
  Inline,
  CopyBlock,
} from '@pgmaps/geo-toolkit/stories/model/types'
import type { ProjectStoryPlaceDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import type { Reader } from '../maps/source'
import type { Book, ChapterOption as Option, Package } from './book'

export type StoryItem =
  | { type: 'image' | 'video'; src: string; label: string; credit?: string; expandable?: boolean }
  | { type: 'diagram'; diagram: Diagram; label: string; stepId?: string; categories: Category[] }
export type StoryCover = { title: string; summary?: string; byline?: string; poster?: string }
export type StoryAction = { choice: number } | { chapter: number } | { category: string | null }
export type StoryStep =
  | {
      type: 'text'
      value: string
      sectionId?: string
      tourId?: string
      stopNumber?: number
      runs?: StoryRun[]
      kind?: 'quote' | 'separator' | 'large-paragraph' | 'list'
      heading?: boolean
      credit?: boolean
      follow?: number
      pair?: number
    }
  | { type: 'action'; label: string; action: StoryAction }
  | { type: 'figure'; item: StoryItem; group?: string }
export function mediaPath(path?: string): path is string {
  return (
    !!path && publicPath(path) && /^\/data\/story-documents\/[a-z0-9-]+\/.+\.(?:svg|png|webp|jpe?g|mp4)$/i.test(path)
  )
}
const name = (id: string) => id.replace(/-/g, ' ').replace(/^./, (s) => s.toUpperCase())

// Keep the catalogue's chapter order and original guide. The linked document supplies the optional map views.
function editorial(book: Book, d: NativeEditorialDocument): Book {
  if (d.schema !== 'pgmaps-editorial-v1' || d.chapters.length !== book.scenes.length)
    throw Error('Unknown document revision.')
  const places: ProjectStoryPlaceDef[] = []
  const properties: Record<string, string> = {}
  for (const m of Object.values(d.maps))
    if (m.categoryProperty) for (const l of m.layers) properties[l.id] = m.categoryProperty
  const colors = Object.fromEntries(d.categories.map((c) => [c.id, c.color]))
  const layers = Object.values(d.maps).flatMap((m) =>
    m.layers.map((l) => ({
      ...l,
      attribution: l.attribution ?? m.attribution,
      category: m.categoryProperty ? { property: m.categoryProperty, colors, fallback: l.fillColor } : l.category,
    })),
  )
  const items = d.chapters.map((): StoryItem[] => [])
  const steps = d.chapters.map((): StoryStep[] => [])
  const comparison: NonNullable<Book['comparison']> = []
  const options = d.chapters.map((c, i) => {
    const choices: Option[] = []
    const flow = steps[i]
    const targets = new Map<string, number>()
    const figure = (item: StoryItem, group?: string) => {
      items[i].push(item)
      flow.push({ type: 'figure', item, group })
    }
    const add = (id: string, label = name(id), pin?: string) => {
      const view = d.views[id]
      if (!view || !d.maps[view.mapId]) throw Error('Unknown map view.')
      if (!targets.has(id)) targets.set(id, choices.length)
      choices.push({ label, scene: { ...book.scenes[i], ...view, placeIds: pin ? [pin] : [] } })
      return choices.length - 1
    }
    function resolveAction(part: Exclude<Inline, string>): StoryAction | undefined {
      const a = part.actionId && d.actions[part.actionId]
      if (!a) return
      if (a.type === 'go-to-chapter') {
        const chapter = d.chapters.findIndex((item) => item.id === a.chapterId)
        if (chapter >= 0) return { chapter }
      }
      if (a.type === 'select-category') return { category: a.categoryId }
      if (a.type === 'set-map-view') {
        // The target map can follow its links. Resolve its index after the chapter is complete.
        const action = { choice: -1 }
        pending.push(() => {
          action.choice = targets.get(a.viewId) ?? add(a.viewId, part.text)
        })
        return action
      }
    }
    function copy(block: CopyBlock | { type: 'credits'; text: Inline[] }) {
      if (block.type === 'separator') {
        flow.push({ type: 'text', value: '', kind: 'separator' })
        return
      }
      const kind = block.type === 'list' || block.type === 'quote' ? block.type : undefined
      for (const parts of block.type === 'list' ? block.items : [block.text]) {
        const runs: StoryRun[] = parts.map((part) =>
          typeof part === 'string' ? part : { ...part, action: resolveAction(part) },
        )
        if (kind === 'list') runs.unshift('• ')
        flow.push({
          type: 'text',
          value: storyWords(runs),
          runs,
          kind,
          heading: block.type === 'heading',
          credit: block.type === 'credits',
        })
        for (const run of runs) {
          if (typeof run !== 'string' && run.action) flow.push({ type: 'action', label: run.text, action: run.action })
        }
      }
    }
    const pending: (() => void)[] = []
    function mapStep(choice: number) {
      flow.push({ type: 'action', label: choices[choice].label, action: { choice } })
    }
    function media(m: Media, anchor?: Extract<StoryStep, { type: 'text' }>, group?: string) {
      if (m.type === 'image' && mediaPath(m.src))
        figure(
          { type: 'image', src: m.src, label: m.caption || m.alt, credit: m.credit, expandable: m.expandable },
          group,
        )
      if (m.type === 'diagram' && d.diagrams[m.diagramId]) {
        const diagram = d.diagrams[m.diagramId]
        figure({ type: 'diagram', label: diagram.title, categories: d.categories, diagram, stepId: m.stepId })
      }
      if (m.type === 'map') mapStep(add(m.viewId))
      if (m.type === 'comparison') {
        ;(comparison[i] ??= []).push([choices.length, choices.length + 1])
        const left = add(m.leftViewId, m.leftLabel)
        const right = add(m.rightViewId, m.rightLabel)
        if (anchor) {
          anchor.follow = left
          anchor.pair = comparison[i].length - 1
        } else {
          mapStep(left)
          mapStep(right)
        }
      }
    }
    for (const b of c.blocks) {
      if (b.type === 'sidecar') {
        for (const step of b.steps) {
          const start = flow.length
          step.content.forEach(copy)
          const first = flow[start]
          if (first?.type === 'text') first.sectionId = step.id
          if (first?.type === 'text' && step.media.type === 'map') first.follow = choices.length
          media(step.media, first?.type === 'text' ? first : undefined)
        }
      } else if (b.type === 'tour') {
        for (const [i, stop] of b.stops.entries()) {
          const title = {
            type: 'text' as const,
            value: stop.label,
            sectionId: stop.id,
            tourId: b.id,
            stopNumber: i + 1,
            heading: true,
            follow: -1,
          }
          flow.push(title)
          media(stop.media)
          stop.content.forEach(copy)
          const id = b.id + '-' + stop.id
          places.push({ id, label: stop.label, coordinates: stop.coordinates, note: stop.media.caption })
          title.follow = add(stop.viewId, stop.label, id)
          mapStep(title.follow)
        }
      } else if (b.type === 'carousel') b.items.forEach((item) => media(item, undefined, b.id))
      else if (b.type === 'map' || b.type === 'comparison' || b.type === 'diagram' || b.type === 'image') media(b)
      else copy(b)
    }
    pending.forEach((resolve) => resolve())
    return choices
  })
  return {
    ...book,
    sectionIds: d.chapters.map((c) => c.id),
    options,
    media: items,
    comparison,
    steps,
    cover: d.cover && { ...d.cover, poster: mediaPath(d.cover.poster) ? d.cover.poster : undefined },
    document: steps.map((flow, i) => [
      ...(i === 0 ? [d.cover?.title, d.cover?.summary, d.cover?.byline].filter((line): line is string => !!line) : []),
      d.chapters[i].title,
      ...flow.flatMap((s) => (s.type === 'text' && s.value ? [s.value] : [])),
    ]),
    editorial: d.categories.length ? { categories: d.categories, properties } : undefined,
    workspace: { ...book.workspace, places, layers },
    layers: layers.map((l) => ({ id: l.id, label: name(l.id) })),
    notice: 'Choose a map step or tour stop. Read project text includes the full chapter notes.',
  }
}

function plain(value?: string) {
  return value ? storyWords(importedCopy(value)) : undefined
}

type TourDocument = {
  root: string
  actions?: {
    origin: string
    target: string
    trigger: string
    event: string
    data: { actionId: string; mapData?: { viewpoint?: unknown; mapLayers?: { id: string; visible: boolean }[] } }
  }[]
  resources: Record<
    string,
    {
      data: {
        url?: string
        deliveryUrl?: string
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
        title?: string
        byline?: string
        summary?: string
        thumbnail?: string
        content?: string
        text?: string
        link?: string
        type?: string
        viewpoint?: unknown
        map?: string
        basemap?: { type: string; value: string }
        caption?: string
        image?: string
        video?: string
        attribution?: string
        contents?: Record<string, string>
        places?: { id: string; featureId: string; title?: string; media?: string; contents?: string[] }[]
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
  const document = book.scenes.map((): string[] => [])
  const steps = book.scenes.map((): StoryStep[] => [])
  type MapStep = { type: 'action'; label: string; action: { choice: number } }
  const mapSteps = book.scenes.map((): { step: MapStep; view: Option }[] => [])
  const slides = book.scenes.map((): { anchor: Extract<StoryStep, { type: 'text' }>; choice: number }[] => [])
  const asset = (id: string) => {
    const source = d.resources[id]?.data
    return [delivery.get(id), source?.deliveryUrl, source?.url].find(mediaPath)
  }
  const cover = ids.map((id) => d.nodes[id]).find((n) => n?.type === 'storycover')
  const thumbnail = cover?.children?.map((child) => d.nodes[child]?.data?.thumbnail).find(Boolean)
  const overlays = book.scenes.map((): Option[] => [])
  const pairs = book.scenes.map((): [number, number][] => [])
  const layers: Book['workspace']['layers'] = []
  const tourLayers: Book['layers'] = []
  function webLayer(id: string, data: string, visibility: { id: string; visible: boolean }[] = []) {
    const layerId = 'map-' + id
    layers.push({
      id: layerId,
      data,
      webMap: visibility,
      idProperty: 'OBJECTID',
      labelProperty: 'name',
      fillColor: '#2563eb',
      fillOpacity: 1,
      lineColor: '#334155',
      lineWidth: 0,
      lineOpacity: 0,
      attribution: 'IPR Prague',
    })
    return layerId
  }
  const seen = new Set<string>()
  const inlineMaps = book.scenes.map((): (() => void)[] => [])
  function visit(id: string, i: number, comparison = false, group?: string) {
    if (!items[i] || seen.has(id)) return
    seen.add(id)
    const node = d.nodes[id],
      data = node?.data
    if (!node) return
    const firstStep = steps[i].length
    const firstPair = pairs[i].length
    const firstOverlay = overlays[i].length
    const credit = node.type === 'attribution'
    const runs = importedCopy(credit ? [data?.content, data?.attribution].filter(Boolean).join(' · ') : data?.text)
    const copy = storyWords(runs)
    if (node.type === 'separator') steps[i].push({ type: 'text', kind: 'separator', value: '' })
    if (copy) {
      document[i].push(copy)
      if (copy !== book.scenes[i].title) {
        const kind =
          data?.type === 'quote' || data?.type === 'large-paragraph'
            ? data.type
            : data?.type === 'bullet-list'
              ? 'list'
              : undefined
        if (node.type === 'button' && data?.link) runs.splice(0, runs.length, { text: copy, href: data.link })
        steps[i].push({ type: 'text', value: copy, runs, kind, credit, heading: /^h[1-6]$/.test(data?.type ?? '') })
        // A link can precede its map. Resolve only links actually present in
        // this paragraph, after tour stops and comparison sides have stable indices.
        for (const a of d.actions ?? []) {
          if (
            a.origin !== id ||
            a.trigger !== 'InlineAction_Apply' ||
            a.event !== 'WebMap_UpdateData' ||
            !a.data?.actionId
          )
            continue
          const linked = runs.filter(
            (r): r is Exclude<StoryRun, string> => typeof r !== 'string' && r.actionId === a.data.actionId,
          )
          if (!linked.length) continue
          inlineMaps[i].push(() => {
            const target = options[i].find((o) => o.scene.visibleLayerIds.includes('map-' + a.target))
            const update = a.data.mapData
            if (!target || !update) return
            const base = d.resources[d.nodes[a.target]?.data?.map ?? '']?.data
            if (update.mapLayers?.some((l) => !base?.mapLayers?.some((v) => v.id === l.id && v.visible === l.visible)))
              return
            const { center, zoom, bearing } = authoredCamera({ ...base, ...update })
            if (!center || zoom == null) return
            const action = { choice: options[i].length }
            const label = storyWords(linked)
            options[i].push({ ...target, label, scene: { ...target.scene, camera: { center, zoom, bearing } } })
            for (const part of linked) part.action = action
          })
        }
      }
    }
    const media = data?.image || data?.video
    if (media) {
      const src = asset(media)
      if (src) {
        const item: StoryItem = {
          type: data?.video ? 'video' : 'image',
          src,
          label: plain(data?.caption) || book.scenes[i].label,
          credit: plain(data?.attribution) || 'IPR Prague',
          expandable: !data?.video,
        }
        items[i].push(item)
        steps[i].push({ type: 'figure', item, group })
      }
    }
    if (node.type === 'webmap' && data?.map) {
      const r = d.resources[data.map]?.data
      const { center, zoom } = authoredCamera({ ...r, ...data })
      if (center && r?.webmapUrl && publicPath(r.webmapUrl)) {
        const layerId = webLayer(id, r.webmapUrl, r.mapLayers)
        const label = (data.caption || name(id)).replace(/^UAP_(Storymapa_)?/i, '').replace(/_/g, ' ')
        overlays[i].push({
          label,
          cameraFit: 'off',
          scene: {
            ...book.scenes[i],
            visibleLayerIds: [layerId],
            placeIds: [],
            camera: { center, zoom: Math.max(1, zoom ?? (comparison ? 15 : 11)) },
          },
        })
        const choice = overlays[i].length - 1
        const step: MapStep = { type: 'action', label, action: { choice } }
        mapSteps[i].push({ step, view: overlays[i][choice] })
        steps[i].push(step)
      }
    }
    for (const child of node.children ?? []) visit(child, i, false, node.type === 'carousel' ? id : undefined)
    const start = overlays[i].length
    for (const child of Object.values(data?.contents ?? {})) visit(child, i, node.type === 'swipe')
    // The two maps belong to the slide's narrative, even when the media
    // comes before the text. Leave standalone swipes available as actions.
    if (node.type === 'immersive-slide') {
      const anchor = steps[i].slice(firstStep).find((step) => step.type === 'text')
      if (anchor) anchor.sectionId = id
      if (anchor && overlays[i].length === firstOverlay + 1) slides[i].push({ anchor, choice: firstOverlay })
      if (anchor && anchor.follow == null && pairs[i].length === firstPair + 1) {
        anchor.pair = firstPair
        const sides = pairs[i][firstPair]
        steps[i] = steps[i].filter(
          (step, j) =>
            j < firstStep ||
            step.type !== 'action' ||
            !('choice' in step.action) ||
            !sides.includes(step.action.choice),
        )
      }
    }
    if (node.type === 'swipe' && overlays[i].length === start + 2) {
      pairs[i].push([start, start + 1])
      // Prefer the survey year over long ArcGIS resource identifiers in the native controls.
      const year = overlays[i][start].label.match(/(?:^|[^0-9])((?:18|19|20)\d{2})(?!\d)/)?.[1]
      if (year) {
        overlays[i][start].label = year + ' map'
        overlays[i][start + 1].label = 'Urban patterns · ' + year
      }
    }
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
    const { geometries, basemap } = d.nodes[data.map]?.data ?? {}
    // Tour maps store their thematic source on the tour-map's basemap
    // resource. webMapLayers retains PGMaps cartography below the overlays.
    const source = basemap?.type === 'resource' && d.resources[basemap.value]?.data
    const visibleLayerIds: string[] = []
    if (source && source.webmapUrl && publicPath(source.webmapUrl)) {
      const layer = webLayer(data.map, source.webmapUrl, source.mapLayers)
      tourLayers.push({ id: layer, label: book.scenes[index].label + ' · Tour ' + trip })
      visibleLayerIds.push(layer)
    }
    for (const [i, stop] of (data.places ?? []).entries()) {
      const start = steps[index].length
      if (stop.title) visit(stop.title, index)
      if (stop.media) visit(stop.media, index)
      for (const child of stop.contents ?? []) visit(child, index)
      const point = geometries?.[stop.featureId]?.nodes[0]
      if (!point || !Number.isFinite(point.long) || !Number.isFinite(point.lat)) continue
      const title = stop.title && plain(d.nodes[stop.title]?.data?.text)
      const label = title || 'Tour ' + trip + ' · Stop ' + (i + 1)
      const coordinates: [number, number] = [point.long, point.lat]
      // ArcGIS feature identifiers are unique within a tour, not across the document.
      const pin = id + '-' + stop.featureId
      places.push({ id: pin, label, coordinates })
      // The first menu item returns to all stops.
      const choice = options[index].length + 1
      const first = steps[index][start]
      if (first?.type === 'text') {
        first.follow = choice
        first.sectionId = stop.id
        first.tourId = id
        first.stopNumber = i + 1
      } else
        steps[index].splice(start, 0, {
          type: 'text',
          value: label,
          sectionId: stop.id,
          tourId: id,
          stopNumber: i + 1,
          heading: true,
          follow: choice,
        })
      steps[index].push({ type: 'action', label, action: { choice } })
      options[index].push({
        label,
        cameraFit: 'off',
        scene: { ...book.scenes[index], visibleLayerIds, placeIds: [pin], camera: { center: coordinates, zoom: 15 } },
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
  const comparison = options.map((list, i) => {
    const offset = list.length
    list.push(...overlays[i])
    for (const { anchor, choice } of slides[i]) anchor.follow = choice + offset
    inlineMaps[i].forEach((resolve) => resolve())
    for (const { step, view } of mapSteps[i]) {
      step.action.choice += offset
      step.label = view.label
    }
    for (const step of steps[i]) {
      if (step.type === 'text' && step.pair != null) step.follow = pairs[i][step.pair][0] + offset
    }
    return pairs[i].map(([a, b]): [number, number] => [offset + a, offset + b])
  })
  if (!places.length) throw Error('Missing tour locations.')
  return {
    ...book,
    sectionIds: headings,
    options,
    comparison,
    media: items,
    document,
    steps,
    cover: cover?.data?.title
      ? {
          title: plain(cover.data.title) || book.scenes[0].title,
          byline: plain(cover.data.byline),
          summary: plain(cover.data.summary),
          poster: thumbnail ? asset(thumbnail) : undefined,
        }
      : undefined,
    layers: [...tourLayers, ...overlays.flat().map((o) => ({ id: o.scene.visibleLayerIds[0], label: o.label }))],
    workspace: { ...book.workspace, places, layers },
    notice: 'Tours and ArcGIS maps · IPR Prague. Building details update automatically as you pan and zoom.',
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
