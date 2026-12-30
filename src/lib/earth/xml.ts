import { DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom'
import type { Point, LineString, Polygon, Position } from 'geojson'

export const KML = 'http://www.opengis.net/kml/2.2'
export const GX = 'http://www.google.com/kml/ext/2.2'
const isKml = (uri: string) =>
  /^https?:\/\/(?:www\.opengis\.net\/kml|earth\.google\.com\/kml|www\.google\.com\/kml\/ext)\/\d/.test(uri)
export type Xml = Element
function read(text: string) {
  let problem = ''
  try {
    return new DOMParser({
      onError: (_level, message) => {
        problem ||= message
        throw Error(message)
      },
    }).parseFromString(text, 'application/xml')
  } catch (error) {
    throw Error(problem || (error instanceof Error ? error.message : 'Invalid KML.'))
  }
}
const PREFIXES: Record<string, string> = {
  gx: GX,
  kml: KML,
  atom: 'http://www.w3.org/2005/Atom',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
  xal: 'urn:oasis:names:tc:ciq:xsdschema:xAL:2.0',
}
const ENTITIES: Record<string, number> = {
  nbsp: 160,
  copy: 169,
  reg: 174,
  deg: 176,
  ndash: 8211,
  mdash: 8212,
  bull: 8226,
}
/** Slips that other programs' exports make and Google Earth opens: a prefix nobody declared, and HTML's own entities. */
function mend(text: string) {
  const used = new Set(Array.from(text.matchAll(/[<\s/]([a-z_][\w.-]*):[a-z_][\w.-]*(?=[\s=/>])/gi), (m) => m[1]))
  const missing = [...used].filter(
    (prefix) =>
      prefix !== 'xml' && prefix !== 'xmlns' && !new RegExp(`\\sxmlns:${prefix.replace(/\./g, '\\.')}\\s*=`).test(text),
  )
  return text
    .replace(/&([a-z]+);/g, (all, name: string) => (Object.hasOwn(ENTITIES, name) ? `&#${ENTITIES[name]};` : all))
    .replace(/<(?:[\w.-]+:)?kml\b/, (tag) =>
      [tag, ...missing.map((prefix) => `xmlns:${prefix}="${PREFIXES[prefix] ?? 'urn:undeclared:' + prefix}"`)].join(
        ' ',
      ),
    )
}
export function parseXml(text: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('KML with a DTD or entity declaration cannot be opened.')
  const source = text.replace(/^\uFEFF?\s*/, '')
  let doc: ReturnType<typeof read>
  try {
    doc = read(source)
  } catch (error) {
    const mended = mend(source)
    if (mended === source) throw error
    doc = read(mended)
  }
  const root = doc.documentElement
  if (!root || root.localName !== 'kml' || (root.namespaceURI && !isKml(root.namespaceURI)))
    throw Error('Expected a KML document.')
  // Bound DOM depth before walking or serializing untrusted extension elements.
  let current: Array<Xml> = [root],
    depth = 0,
    count = 0
  while (current.length) {
    count += current.length
    if (++depth > 100 || count > 250000) throw Error('KML exceeds 100 levels or 250,000 elements.')
    current = current.flatMap((el) => Array.from(el.children))
  }
  return root
}
export function serialize(root: Xml) {
  return new XMLSerializer()
    .serializeToString(root.ownerDocument!)
    .replace(/^(<\?xml [^?]*encoding=['"])[^'"]+/i, '$1UTF-8')
}

export const children = (el?: Xml, tag?: string) =>
  el
    ? Array.from(el.children).filter((n) => (!tag || n.localName === tag) && (!n.namespaceURI || isKml(n.namespaceURI)))
    : []
export const child = (el: Xml | undefined, tag: string) => children(el, tag)[0] as Xml | undefined
export const value = (el: Xml | undefined, tag: string) => child(el, tag)?.textContent?.trim() ?? ''
export function numeric(el: Xml | undefined, tag: string, fallback = 0) {
  const v = value(el, tag)
  return v && Number.isFinite(Number(v)) ? Number(v) : fallback
}
export const enabled = (s: string) => !['0', 'false'].includes(s.toLowerCase())
export function pairs(text: string) {
  const list = text
    .trim()
    .split(/\s+/)
    .map((tuple) =>
      tuple
        .replace(/,$/, '')
        .split(',')
        .map((token) => (token.trim() ? Number(token) : NaN)),
    )
  if (
    list.some(
      (p) => p.length < 2 || p.length > 3 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90,
    )
  )
    return []
  return list
}
export type Shape = Point | LineString | Polygon
export interface Part {
  geometry: Shape
  tags: Xml[]
  altitudeMode: string
}
/** `closeRings` joins the ends of a polygon left open, for a reader that only takes the shapes. */
export function parts(mark: Xml, closeRings = false) {
  const result: Part[] = []
  let invalid = 0
  function visit(el: Xml) {
    if (el.localName === 'MultiGeometry') return children(el).forEach(visit)
    if (!['Point', 'LineString', 'Polygon'].includes(el.localName!)) return
    const rings = [child(el, 'outerBoundaryIs'), ...children(el, 'innerBoundaryIs')]
    const tags =
      el.localName === 'Polygon'
        ? rings.map((r) => child(child(r, 'LinearRing'), 'coordinates'))
        : [child(el, 'coordinates')]
    const coords = tags.map((tag) => pairs(tag?.textContent ?? ''))
    if (closeRings && el.localName === 'Polygon')
      for (const ring of coords)
        if (ring.length >= 3 && (ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1]))
          ring.push([...ring[0]])
    let geometry: Shape | undefined
    if (el.localName === 'Point' && coords[0].length === 1) geometry = { type: 'Point', coordinates: coords[0][0] }
    if (el.localName === 'LineString' && coords[0].length >= 2)
      geometry = { type: 'LineString', coordinates: coords[0] }
    if (
      el.localName === 'Polygon' &&
      coords.every((r) => r.length >= 4 && r[0][0] === r.at(-1)![0] && r[0][1] === r.at(-1)![1])
    )
      geometry = { type: 'Polygon', coordinates: coords }
    if (geometry)
      result.push({ geometry, tags: tags as Xml[], altitudeMode: value(el, 'altitudeMode') || 'clampToGround' })
    else invalid++
  }
  children(mark).forEach(visit)
  return { result, invalid }
}
export function attributes(mark: Xml) {
  const data: Record<string, string> = Object.create(null)
  for (const entry of children(child(mark, 'ExtendedData'))) {
    if (entry.localName === 'Data' && entry.getAttribute('name'))
      data[entry.getAttribute('name')!] = value(entry, 'value')
    for (const d of children(entry, 'SimpleData'))
      if (d.getAttribute('name')) data[d.getAttribute('name')!] = d.textContent?.trim() ?? ''
  }
  return data
}

export function rings(shape: Shape): Position[][] {
  switch (shape.type) {
    case 'Point':
      return [[shape.coordinates]]
    case 'LineString':
      return [shape.coordinates]
    case 'Polygon':
      return shape.coordinates
  }
}
export function append(parent: Xml, tag: string, text?: string | number) {
  const el = parent.ownerDocument!.createElementNS(
    tag.startsWith('gx:') ? GX : parent.namespaceURI === GX ? KML : parent.namespaceURI,
    tag,
  )
  if (text !== undefined) el.textContent = String(text)
  parent.appendChild(el)
  return el
}
// Respect KML AbstractFeature's sequence when adding a previously absent field.
const order = [
  'name',
  'visibility',
  'open',
  'author',
  'link',
  'address',
  'AddressDetails',
  'phoneNumber',
  'Snippet',
  'snippet',
  'description',
]
export function setField(parent: Xml, field: 'name' | 'visibility' | 'description', text: string) {
  const existing = child(parent, field)
  if (existing) {
    existing.textContent = text
    return
  }
  const before = Array.from(parent.children).find(
    (c) => order.indexOf(c.localName!) < 0 || order.indexOf(c.localName!) > order.indexOf(field),
  )
  const tag = append(parent, field, text)
  if (before) parent.insertBefore(tag, before)
}
