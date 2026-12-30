import type { FeatureCollection } from 'geojson'
import { assetPath, imageMime, kmlText, type Archive } from './archive'
import { attributes, child, children, enabled, numeric, parseXml, parts, value, type Xml } from './xml'
import {
  groundCorners,
  modelElements,
  placement,
  regionFor,
  symbolFor,
  type Coordinate,
  type Region,
} from './presentation'
import { checkElements } from './validate'
import { playlist, timeFor, viewFor } from './time'

const features = new Set([
  'Document',
  'Folder',
  'Placemark',
  'NetworkLink',
  'GroundOverlay',
  'ScreenOverlay',
  'PhotoOverlay',
  'Tour',
])
export const featureChildren = (parent: Xml) => children(parent).filter((e) => features.has(e.localName!))
function readFeature(el: Xml, styles: Map<string, Xml>, route: number[], path: string) {
  const kind = el.localName!
  const shapes = parts(el)
  const symbol = symbolFor(el, styles)
  const models = el.localName === 'Placemark' ? modelElements(el).map(placement) : []
  const model = models[0]
  const link = child(el, 'Link') ?? child(el, 'Url')
  const href =
    kind === 'NetworkLink' ? value(link, 'href') : model ? model.href : value(child(el, 'Icon'), 'href') || symbol.icon
  const data = attributes(el)
  return {
    kind,
    route,
    path,
    el,
    symbol,
    parts: shapes.result,
    invalid: shapes.invalid,
    name: value(el, 'name') || kind,
    description: value(el, 'description'),
    data,
    visible: enabled(value(el, 'visibility')),
    href,
    asset: assetPath(path, href),
    photo: assetPath(path, data.photo ?? ''),
    order: numeric(el, 'drawOrder'),
    viewRefresh: value(link, 'viewRefreshMode'),
    onExpire: value(link, 'refreshMode') === 'onExpire',
    viewDelay: Math.min(60000, Math.max(1000, 1000 * numeric(link, 'viewRefreshTime', 4))),
    refresh:
      value(link, 'refreshMode') === 'onInterval'
        ? Math.min(86400, Math.max(30, numeric(link, 'refreshInterval', 30)))
        : 0,
    view: viewFor(el),
    steps: playlist(el),
    time: timeFor(el),
    region: regionFor(el),
    corners: kind === 'GroundOverlay' ? groundCorners(el) : undefined,
    model: models.length ? model : undefined,
    models,
  }
}
type Entry = ReturnType<typeof readFeature>
export interface Place extends Entry {
  id: string
  parent?: string
  depth: number
  archive: Archive
  active: boolean
  from: number
  until: number
}

function page(archive: Archive, path: string) {
  const root = parseXml(kmlText(archive, path))
  const styles = new Map<string, Xml>()
  const ids = new Set<string>()
  const warnings = new Set<string>()
  const elements = Array.from(root.getElementsByTagName('*'))
  for (const el of elements) {
    const id = el.getAttribute('id')
    if (!id) continue
    if (ids.has(id)) warnings.add('Duplicate XML IDs.')
    if (!/^[\p{L}_][\p{L}\p{N}_.\p{M}-]*$/u.test(id)) warnings.add('Invalid XML IDs.')
    ids.add(id)
    if (el.localName === 'Style' || el.localName === 'StyleMap') styles.set('#' + id, el)
  }
  checkElements(elements, styles, warnings)
  const entries: Entry[] = []
  function walk(parent: Xml, route: number[]) {
    featureChildren(parent).forEach((el, i) => {
      const next = [...route, i]
      const entry = readFeature(el, styles, next, path)
      if (entry.invalid) warnings.add('Invalid coordinates or open rings.')
      for (const m of entry.models) {
        if (!archive.files.has(assetPath(path, m.href) ?? ''))
          warnings.add('Missing or external model saved without preview.')
        if (!/\.(dae|glb|gltf)$/i.test(m.href)) warnings.add('Unsupported model format saved without preview.')
      }
      if (entry.kind === 'Placemark' && !entry.parts.length && !entry.model)
        warnings.add('Placemarks without supported geometry.')
      if (entry.kind === 'PhotoOverlay') warnings.add('PhotoOverlay saved without preview.')
      if (entry.kind === 'GroundOverlay' && !entry.corners) warnings.add('Ground overlay has invalid bounds.')
      if ((child(el, 'TimeSpan') || child(el, 'TimeStamp')) && !entry.time) warnings.add('Invalid time bounds.')
      if (entry.kind === 'Tour') {
        if (entry.steps.some((step) => !step.supported))
          warnings.add('Some tour commands are preserved without playback.')
        if (entry.steps.some((step) => step.sound && !archive.files.has(assetPath(path, step.sound) ?? '')))
          warnings.add('Only sounds bundled in the KMZ can play.')
      }
      entries.push(entry)
      walk(el, next)
    })
  }
  walk(root, [])
  const control = child(root, 'NetworkLinkControl')
  return {
    entries,
    warnings,
    minimum: Math.max(0, numeric(control, 'minRefreshPeriod')) * 1000,
    expires: Date.parse(value(control, 'expires')),
  }
}

// A large SuperOverlay can have thousands of KML tiles. Index only the current region,
// retaining a bounded set of parsed pages for the return journey.
const cache = new WeakMap<Archive, Map<string, ReturnType<typeof page>>>()
function getPage(archive: Archive, path: string) {
  let pages = cache.get(archive)
  if (!pages) {
    pages = new Map()
    cache.set(archive, pages)
  }
  let data = pages.get(path)
  if (!data) {
    data = page(archive, path)
    if (pages.size >= 256) pages.delete(pages.keys().next().value!)
    pages.set(path, data)
  }
  return data
}
export interface Options {
  inView?: (box: Region) => boolean
  remote?: ReadonlyMap<string, Archive>
  preview?: { archive: Archive; path: string; flags: ReadonlyMap<string, boolean> }
}
export function indexDocument(archive: Archive, { inView, remote, preview }: Options = {}) {
  const places: Place[] = []
  const lookup = new Map<string, Place>()
  const warnings = new Set<string>()
  const times = new Set<number>()
  let documents = 0,
    hasRegions = false,
    bytes = 0
  function add(source: Archive, path: string, via?: Place, stack: string[] = []) {
    if (stack.includes(path) || stack.length >= 16) {
      warnings.add('Cyclic or deeply nested NetworkLink stopped.')
      return
    }
    if (++documents > 512 || (bytes += source.files.get(path)!.length) > 32 * 1024 * 1024) {
      warnings.add('Linked document limit reached. Zoom in to see fewer tiles.')
      return
    }
    const data = getPage(source, path)
    data.warnings.forEach((w) => warnings.add(w))
    const prefix = via ? via.id + '/' : ''
    for (const entry of data.entries) {
      if (places.length >= 25000) throw Error('This view exceeds 25,000 places.')
      const id = prefix + entry.route.join('.')
      const parent = entry.route.length === 1 ? via : lookup.get(prefix + entry.route.slice(0, -1).join('.'))
      const from = Math.max(parent?.from ?? -Infinity, entry.time?.start ?? -Infinity)
      const until = Math.min(parent?.until ?? Infinity, entry.time?.end ?? Infinity)
      if (entry.time) {
        if (Number.isFinite(entry.time.start)) times.add(entry.time.start)
        else if (Number.isFinite(entry.time.end)) times.add(entry.time.end - 1)
      }
      if (entry.region) hasRegions = true
      const target = entry.el.getAttribute('id')
      const visible =
        (target && preview?.archive === source && preview.path === path ? preview.flags.get(target) : undefined) ??
        entry.visible
      const active = (parent?.active ?? true) && visible && (!entry.region || !inView || inView(entry.region))
      const node: Place = {
        ...entry,
        visible,
        id,
        parent: parent?.id,
        depth: parent ? parent.depth + 1 : 0,
        archive: source,
        active,
        from,
        until,
      }
      if (entry.href && !entry.model && entry.kind !== 'NetworkLink' && !imageMime(pictureBytes(node)))
        warnings.add('External or missing assets saved without preview.')
      lookup.set(id, node)
      places.push(node)
      if (entry.kind !== 'NetworkLink' || !active) continue
      const local = entry.asset && /\.kml$/i.test(entry.asset) && source.files.has(entry.asset)
      const loaded = source.linked?.documents.get(entry.href) ?? remote?.get(id)
      try {
        if (local) add(source, entry.asset!, node, [...stack, path])
        else if (loaded) add(loaded, loaded.root, node, [])
        else if (!/^https:\/\//i.test(entry.href)) warnings.add('Missing or unsupported NetworkLink target.')
      } catch (e) {
        warnings.add(e instanceof Error ? e.message : 'Could not open a linked KML.')
      }
    }
  }
  add(archive, archive.root)
  if (places.reduce((count, p) => count + (p.active ? p.models.length : 0), 0) > 16)
    warnings.add('Only the first 16 visible models render in 3D.')
  if (new Set(places.map((p) => p.symbol.icon).filter(Boolean)).size > 256)
    warnings.add('Only the first 256 different icons are drawn.')
  if (!places.length) warnings.add('No supported places. The original document is retained.')
  const { minimum, expires } = getPage(archive, archive.root)
  return {
    archive,
    places,
    lookup,
    minimum,
    expires,
    warnings: [...warnings],
    times: [...times].sort((a, b) => a - b),
    hasRegions,
  }
}
export const pictureBytes = (node: Place) =>
  (node.asset ? node.archive.files.get(node.asset) : undefined) ?? node.archive.linked?.images.get(node.href)
export type Book = ReturnType<typeof indexDocument>
export const visibleAt = (node: Place, at?: number) =>
  node.active && (at === undefined || (node.from <= at && at < node.until))
export function subtree(book: Book, node?: Place) {
  if (!node) return book.places
  const start = book.places.indexOf(node)
  let end = start + 1
  while (end < book.places.length && book.places[end].depth > node.depth) end++
  return book.places.slice(start, end)
}
export function vectors(nodes: Place[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: nodes.flatMap((n) =>
      n.parts.map(({ geometry }) => ({
        type: 'Feature' as const,
        geometry,
        properties: { ...n.data, name: n.name, description: n.description },
      })),
    ),
  }
}
export function extent(nodes: Place[]) {
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  function add(p: number[]) {
    west = Math.min(west, p[0])
    east = Math.max(east, p[0])
    south = Math.min(south, p[1])
    north = Math.max(north, p[1])
  }
  for (const n of nodes) {
    n.corners?.forEach(add)
    for (const model of n.models) add(model.center)
    for (const { geometry: g } of n.parts) {
      if (g.type === 'Point') add(g.coordinates)
      else if (g.type === 'LineString') g.coordinates.forEach(add)
      else g.coordinates.forEach((r) => r.forEach(add))
    }
  }
  if (Number.isFinite(west))
    return [
      [west, south],
      [east, north],
    ] as [Coordinate, Coordinate]
}
