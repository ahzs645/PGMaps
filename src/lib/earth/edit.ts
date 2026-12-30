import type { FeatureCollection } from 'geojson'
import { decimalText, writeKml } from '../gis/kml'
import { layersFromGeoJson } from '../gis/layers'
import { kmlText, type Archive } from './archive'
import { featureChildren, type Place } from './document'
import { append, child, children, GX, KML, parseXml, parts, rings, serialize, type Shape, type Xml } from './xml'
import { modelElements, type Coordinate, type Quad } from './presentation'

const encoder = new TextEncoder()
export function newDocument(name = 'Places') {
  const root = parseXml(`<?xml version="1.0" encoding="UTF-8"?><kml xmlns="${KML}" xmlns:gx="${GX}"><Document/></kml>`)
  append(child(root, 'Document')!, 'name', name)
  return {
    name: name + '.kml',
    root: 'doc.kml',
    files: new Map([['doc.kml', encoder.encode(serialize(root))]]),
    zipped: false,
  } as Archive
}

// Copy only the edited KML entry. Retain unknown siblings, comments, namespaces,
// StyleMaps, models, source image paths and even unreferenced archive members.
export function edit(archive: Archive, place: Place | undefined, change: (el: Xml) => void): Archive {
  if (place && place.archive !== archive) throw Error('Linked remote places are read only.')
  const path = place?.path ?? archive.root
  const root = parseXml(kmlText(archive, path))
  let target = root
  if (place) {
    for (const i of place.route) target = featureChildren(target)[i]
  } else {
    target = featureChildren(root)[0]
    if (!target || !['Document', 'Folder'].includes(target.localName!)) {
      const container = append(root, 'Document')
      if (target) container.appendChild(target)
      target = container
    }
  }
  change(target)
  const files = new Map(archive.files)
  const text = serialize(root)
  parseXml(text)
  files.set(path, encoder.encode(text))
  return { ...archive, files, original: undefined }
}

export function setGeometry(el: Xml, index: number, shape: Shape) {
  const part = parts(el).result[index]
  if (!part || part.geometry.type !== shape.type || part.tags.length !== rings(shape).length)
    throw Error('Geometry structure changed.')
  rings(shape).forEach((ring, i) => {
    part.tags[i].textContent = ring.map((p) => p.map(decimalText).join(',')).join(' ')
  })
  if (parts(el).result.length <= index) throw Error('Invalid geometry.')
}

export function addLayer(parent: Xml, name: string, collection: FeatureCollection) {
  const { layers, warnings } = layersFromGeoJson(
    {
      ...collection,
      features: collection.features.map((f) => ({
        ...f,
        properties: Object.fromEntries(Object.entries(f.properties ?? {}).filter(([key]) => !key.startsWith('__'))),
      })),
    },
    { name },
  )
  const out = writeKml(layers, { name })
  const parsed = child(parseXml(out.kml), 'Document')!
  // Inline the generated layer styles so their generated IDs cannot collide with existing ones.
  for (const folder of children(parsed, 'Folder')) {
    for (const mark of children(folder, 'Placemark')) {
      const ref = child(mark, 'styleUrl')
      if (!ref) continue
      const style = children(parsed, 'Style').find((el) => '#' + el.getAttribute('id') === ref.textContent)
      if (style) {
        const inline = style.cloneNode(true) as Xml
        inline.removeAttribute('id')
        mark.replaceChild(inline, ref)
      }
    }
    parent.appendChild(parent.ownerDocument!.importNode(folder, true))
  }
  return [...warnings, ...out.warnings]
}

export function addModel(
  archive: Archive,
  name: string,
  bytes: Uint8Array,
  center: Coordinate,
  resources: ReadonlyMap<string, Uint8Array> = new Map(),
) {
  const ext = name.split('.').at(-1)!.toLowerCase()
  const limit = 16 * 1024 * 1024
  if (!center.every(Number.isFinite) || Math.abs(center[0]) > 180 || Math.abs(center[1]) > 90)
    throw Error('Invalid model location.')
  if (!['glb', 'gltf', 'dae'].includes(ext) || !bytes.length || bytes.length > limit)
    throw Error('Choose a DAE, GLB or glTF up to 16 MiB.')
  let total = bytes.length
  for (const [key, file] of resources) {
    if (
      !/^[^/\\:?#]+?\.(bin|png|jpg|jpeg|webp|gif)$/i.test(key) ||
      key.length > 255 ||
      [...key].some((c) => c.charCodeAt(0) < 32)
    )
      throw Error('Choose a BIN buffer or raster texture with a simple filename.')
    total += file.length
  }
  if (resources.size > 64 || total > limit) throw Error('A model with its files can use up to 64 resources and 16 MiB.')
  if (
    archive.files.size + resources.size + 1 > 10000 ||
    [...archive.files.values()].reduce((sum, file) => sum + file.length, total) > 128 * 1024 * 1024
  )
    throw Error('This model would exceed the KMZ archive limits.')
  const folder = archive.root.slice(0, archive.root.lastIndexOf('/') + 1)
  let i = 1
  while (
    archive.files.has(folder + `models/model-${i}.${ext}`) ||
    (resources.size && [...archive.files.keys()].some((key) => key.startsWith(folder + `models/model-${i}/`)))
  )
    i++
  const dir = resources.size ? `models/model-${i}/` : 'models/'
  const path = dir + `model-${i}.${ext}`
  const next = edit(archive, undefined, (container) => {
    const mark = append(container, 'Placemark')
    append(mark, 'name', name)
    const model = append(mark, 'Model')
    append(model, 'altitudeMode', 'relativeToGround')
    const location = append(model, 'Location')
    append(location, 'longitude', decimalText(center[0]))
    append(location, 'latitude', decimalText(center[1]))
    append(location, 'altitude', 0)
    const orientation = append(model, 'Orientation')
    for (const axis of ['heading', 'tilt', 'roll']) append(orientation, axis, 0)
    const scale = append(model, 'Scale')
    for (const axis of ['x', 'y', 'z']) append(scale, axis, 1)
    append(append(model, 'Link'), 'href', path)
  })
  next.files.set(folder + path, bytes)
  for (const [key, file] of resources) next.files.set(folder + dir + key, file)
  return { ...next, zipped: true, name: next.name.replace(/\.kml$/i, '.kmz') }
}

export function groundArchive(name: string, corners: Quad, png: Uint8Array) {
  const [[west, north], , [east, south]] = corners
  const archive = edit(newDocument(name), undefined, (container) => {
    const overlay = append(container, 'GroundOverlay')
    append(overlay, 'name', name)
    append(append(overlay, 'Icon'), 'href', 'rectified.png')
    const box = append(overlay, 'LatLonBox')
    for (const [key, v] of Object.entries({ north, south, east, west })) append(box, key, decimalText(v))
  })
  archive.files.set('rectified.png', png)
  return { ...archive, name: name + '.kmz', zipped: true }
}

/** Fill only missing containers. Keep imported Link, ResourceMap and extension children in place. */
export function updateModel(mark: Xml, values: Record<string, number>, mode?: string, index = 0) {
  const model = modelElements(mark)[index]
  if (!model) throw Error('Missing model.')
  if (mode) {
    if (!['absolute', 'relativeToGround', 'clampToGround'].includes(mode)) throw Error('Unknown model altitude mode.')
    const existing = child(model, 'altitudeMode')
    const tag = append(model, 'altitudeMode', mode)
    if (existing) model.replaceChild(tag, existing)
    else if (model.firstChild !== tag) model.insertBefore(tag, model.firstChild)
  }
  const groups = [
    ['Location', ['longitude', 'latitude', 'altitude']],
    ['Orientation', ['heading', 'tilt', 'roll']],
    ['Scale', ['x', 'y', 'z']],
  ] as const
  const order = ['Location', 'Orientation', 'Scale', 'Link', 'ResourceMap']
  for (const [group, keys] of groups) {
    const edits = keys.filter((key) => Object.prototype.hasOwnProperty.call(values, key))
    if (!edits.length) continue
    let container = child(model, group)
    if (!container) {
      const before = children(model).find((el) => order.indexOf(el.localName!) > order.indexOf(group))
      container = append(model, group)
      if (before) model.insertBefore(container, before)
    }
    for (const key of edits) {
      const n = values[key]
      if (
        !Number.isFinite(n) ||
        (key === 'longitude' && Math.abs(n) > 180) ||
        (key === 'latitude' && Math.abs(n) > 90) ||
        (key === 'tilt' && (n < 0 || n > 180)) ||
        (key === 'roll' && Math.abs(n) > 180) ||
        (key === 'heading' && Math.abs(n) > 360) ||
        (group === 'Scale' && n <= 0)
      )
        throw Error('Invalid model placement.')
      let tag = child(container, key)
      if (!tag) {
        const before = keys
          .slice(keys.findIndex((k) => k === key) + 1)
          .map((k) => child(container, k))
          .find(Boolean)
        tag = append(container, key)
        if (before) container.insertBefore(tag, before)
      }
      tag.textContent = decimalText(n)
    }
  }
}
