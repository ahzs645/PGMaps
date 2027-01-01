/**
 * Library items to and from files: GeoJSON, GPX, KML, FIT and TCX in; GeoJSON and GPX out. Reuses the field
 * notes' GPX reader (src/lib/fieldNotes/gpx.ts). KML is read by a parser the caller passes in (the
 * web's `parseKmlText`, the phone's `parseKml`), so this file stays free of either's dependencies.
 */
import { readGpx } from '../fieldNotes/gpx'
import type { FieldNote } from '../fieldNotes/notebook'
import { fitTracks, isTcxText, tcxTracks, watchTitle } from '../fieldNotes/watch'
import {
  LIBRARY_KINDS,
  MAX_LIST_ITEMS,
  asRecord,
  exportedTrail,
  readTrail,
  itemLabel,
  type LibraryItem,
  type LibraryItemInput,
  type LibraryKind,
  type LibrarySource,
  type Position,
} from './model'
import { escapeXml } from '@/lib/escapeXml'

export interface ReadItems {
  items: LibraryItemInput[]
  /** Features that are not a point, line or polygon, or past `MAX_LIST_ITEMS`. */
  skipped: number
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

function tagsOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string')
  if (typeof value === 'string')
    return value
      .split(/[,;]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
  return []
}

/** One GeoJSON feature as items: a multi-part feature becomes one item a part. */
function featureItems(feature: unknown, source: LibrarySource | undefined): LibraryItemInput[] {
  const record = asRecord(feature)
  const geometry = asRecord(record?.geometry)
  if (!record || !geometry) return []
  const properties = asRecord(record.properties) ?? {}
  const named = LIBRARY_KINDS.includes(properties.kind as LibraryKind) ? (properties.kind as LibraryKind) : undefined
  const title = text(properties.title) ?? text(properties.name) ?? ''
  const notes =
    text(properties.notes) ?? text(properties.note) ?? text(properties.description) ?? text(properties.desc) ?? ''
  const base = {
    title,
    notes,
    tags: tagsOf(properties.tags),
    trail: readTrail(properties.trail),
    ...((text(properties.colour) ?? text(properties.color))
      ? { colour: text(properties.colour) ?? text(properties.color) }
      : {}),
    ...(text(properties.attribution)
      ? { source: { ...source, attribution: text(properties.attribution) } }
      : source
        ? { source }
        : {}),
  }
  const parts = (type: string, coordinates: unknown): Array<{ type: string; coordinates: unknown }> =>
    Array.isArray(coordinates) ? coordinates.map((c) => ({ type, coordinates: c })) : []
  const coordinates = geometry.coordinates
  const each = (kind: LibraryKind, list: Array<{ type: string; coordinates: unknown }>): LibraryItemInput[] =>
    list.map((g, index) => ({
      ...base,
      kind,
      title: list.length > 1 && title ? `${title} (${index + 1})` : title,
      geometry: g,
    }))
  switch (geometry.type) {
    case 'Point':
      return each(named === 'note' ? 'note' : 'waypoint', [{ type: 'Point', coordinates }])
    case 'MultiPoint':
      return each(named === 'note' ? 'note' : 'waypoint', parts('Point', coordinates))
    case 'LineString':
      return each(named === 'track' ? 'track' : 'route', [{ type: 'LineString', coordinates }])
    case 'MultiLineString':
      return each(named === 'track' ? 'track' : 'route', parts('LineString', coordinates))
    case 'Polygon':
      return each('area', [{ type: 'Polygon', coordinates }])
    case 'MultiPolygon':
      return each('area', parts('Polygon', coordinates))
    default:
      return []
  }
}

/** Items in a GeoJSON FeatureCollection (or a single Feature). */
export function itemsFromGeoJson(value: unknown, source?: LibrarySource): ReadItems {
  const record = asRecord(value)
  const features = record?.type === 'Feature' ? [record] : Array.isArray(record?.features) ? record.features : null
  if (!features) throw Error('Choose a GeoJSON feature collection.')
  const items: LibraryItemInput[] = []
  let skipped = 0
  for (const feature of features) {
    const found = featureItems(feature, source)
    if (!found.length) skipped++
    for (const item of found) {
      if (items.length < MAX_LIST_ITEMS) items.push(item)
      else skipped++
    }
  }
  return { items, skipped }
}

/**
 * A field note as an item: a point note is a `note`, a line a `route`, a polygon an `area` and a
 * recorded track a `track` with its elevations. `pointKind` makes GPX waypoints `waypoint`s.
 */
export function itemFromFieldNote(note: FieldNote, options: { pointKind?: LibraryKind; source?: LibrarySource } = {}) {
  const kind: LibraryKind =
    note.kind === 'point'
      ? (options.pointKind ?? 'note')
      : note.kind === 'polygon'
        ? 'area'
        : note.kind === 'track'
          ? 'track'
          : 'route'
  const positions: Position[] = note.points.map(([lng, lat], index) => {
    const elevation = note.fixes?.[index]?.elevationM
    return kind === 'track' && typeof elevation === 'number' ? [lng, lat, elevation] : [lng, lat]
  })
  const geometry =
    kind === 'area'
      ? { type: 'Polygon', coordinates: [[...positions, positions[0]]] }
      : kind === 'route' || kind === 'track'
        ? { type: 'LineString', coordinates: positions }
        : { type: 'Point', coordinates: positions[0] }
  return {
    kind,
    title: note.title ?? '',
    notes: note.note,
    tags: note.category ? [note.category] : [],
    geometry,
    ...(note.color ? { colour: note.color } : {}),
    ...(options.source ? { source: options.source } : {}),
  } satisfies LibraryItemInput
}

/** Items in a GPX file: waypoints, routes and each track segment. */
export function itemsFromGpx(gpx: string, at: string, source?: LibrarySource): ReadItems {
  let i = 0
  const viewpoints = new Set<FieldNote>()
  const trails = new Map<FieldNote, LibraryItem['trail']>()
  const credits = new Map<FieldNote, string>()
  const notes = readGpx(
    gpx,
    () => String(i++),
    at,
    (note, element) => {
      const src = element.getElementsByTagNameNS(element.namespaceURI, 'src').item(0)
      if (src?.parentNode === element && src.textContent?.trim()) credits.set(note, src.textContent.trim())
      const ext = element.getElementsByTagNameNS('https://pgmaps.ca/trail/1', 'trail').item(0)
      if (ext?.parentNode?.parentNode === element && ext.textContent && ext.textContent.length < 64000) {
        try {
          trails.set(note, readTrail(JSON.parse(ext.textContent)))
        } catch {
          /* Keep a valid GPX line even when an extension is damaged. */
        }
      }
      if (note.kind !== 'point') return
      const type = element.getElementsByTagNameNS(element.namespaceURI, 'type').item(0)
      if (
        (type?.parentNode === element && /^viewpoint$/i.test(type.textContent?.trim() ?? '')) ||
        /\b(viewpoint|lookout|overlook)\b/i.test(note.title ?? '')
      )
        viewpoints.add(note)
    },
  )
  const items = notes.slice(0, MAX_LIST_ITEMS).map((note) => {
    const attribution = credits.get(note)
    const item: LibraryItemInput = itemFromFieldNote(note, {
      pointKind: 'waypoint',
      source: attribution ? { ...source, attribution } : source,
    })
    if (trails.has(note)) item.trail = trails.get(note)
    return viewpoints.has(note) ? { ...item, tags: ['viewpoint'] } : item
  })
  return { items, skipped: Math.max(0, notes.length - MAX_LIST_ITEMS) }
}

/** A watch's activities, each one track with its heights. The library keeps no times. */
function itemsFromWatch(tracks: ReturnType<typeof fitTracks>, source: LibrarySource): ReadItems {
  const items = tracks.slice(0, MAX_LIST_ITEMS).map(
    (track): LibraryItemInput => ({
      kind: 'track',
      title: watchTitle(track),
      tags: track.type ? [track.type] : [],
      geometry: {
        type: 'LineString',
        coordinates: track.points.map((p) => (p.ele === undefined ? [p.lng, p.lat] : [p.lng, p.lat, p.ele])),
      },
      source,
    }),
  )
  return { items, skipped: tracks.length - items.length }
}

/** Items in a Garmin FIT activity, which is bytes, not text (`isFitFile` tells). */
export const itemsFromFit = (name: string, data: Uint8Array) =>
  itemsFromWatch(fitTracks(data), { name: name.slice(0, 200) })

export type KmlParser = (text: string) => unknown

/** Items in a file by its name and text: `.gpx`, `.tcx`, `.kml` (with `kml`), or GeoJSON. */
export function itemsFromFile(name: string, content: string, options: { at: string; kml?: KmlParser }): ReadItems {
  const source: LibrarySource = { name: name.slice(0, 200) }
  if (isTcxText(content)) return itemsFromWatch(tcxTracks(content), source)
  if (/\.gpx$/i.test(name) || /^\s*<\?xml[^>]*>\s*<gpx\b/i.test(content.slice(0, 300)))
    return itemsFromGpx(content, options.at, source)
  if (/\.kml$/i.test(name) || /<kml\b/i.test(content.slice(0, 500))) {
    if (!options.kml) throw Error('KML cannot be read here.')
    return itemsFromGeoJson(options.kml(content), source)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw Error('Choose a GeoJSON, GPX, KML, FIT or TCX file.')
  }
  return itemsFromGeoJson(parsed, source)
}

// --- Export --------------------------------------------------------------------------------------

/** Items as a GeoJSON FeatureCollection; properties carry what another GIS can keep. */
export function itemsToGeoJson(items: readonly LibraryItem[], name?: string) {
  return {
    type: 'FeatureCollection' as const,
    ...(name ? { name } : {}),
    features: items
      .filter((item) => item.geometry)
      .map((item) => ({
        type: 'Feature' as const,
        geometry: item.geometry!,
        properties: {
          name: itemLabel(item),
          ...(item.trail ? { trail: exportedTrail(item, items) } : {}),
          kind: item.kind,
          ...(item.notes ? { notes: item.notes } : {}),
          ...(item.tags.length ? { tags: item.tags } : {}),
          ...(item.colour ? { colour: item.colour } : {}),
          ...(item.source?.attribution ? { attribution: item.source.attribution } : {}),
          ...(item.source?.name ? { source: item.source.name } : {}),
        },
      })),
  }
}

const at = ([lng, lat]: Position) => `lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"`
const ele = (p: Position) => (p[2] !== undefined ? `<ele>${p[2].toFixed(1)}</ele>` : '')

/** Items as GPX 1.1: points as waypoints, routes as routes, tracks and area outlines as tracks. */
export function itemsToGpx(items: readonly LibraryItem[], name?: string): string {
  const label = (item: LibraryItem) =>
    `<name>${escapeXml(itemLabel(item))}</name>` +
    (item.notes ? `<desc>${escapeXml(item.notes)}</desc>` : '') +
    (item.source?.attribution ? `<src>${escapeXml(item.source.attribution)}</src>` : '') +
    `<type>${item.kind === 'waypoint' && item.tags.includes('viewpoint') ? 'viewpoint' : item.kind}</type>` +
    (item.trail
      ? '<extensions><pg:trail xmlns:pg="https://pgmaps.ca/trail/1">' +
        escapeXml(JSON.stringify(exportedTrail(item, items))) +
        '</pg:trail></extensions>'
      : '')
  const parts: string[] = []
  for (const item of items) {
    const g = item.geometry
    if (g?.type === 'Point') parts.push(`<wpt ${at(g.coordinates)}>${label(item)}</wpt>`)
  }
  for (const item of items) {
    const g = item.geometry
    if (g?.type === 'LineString' && item.kind === 'route')
      parts.push(`<rte>${label(item)}${g.coordinates.map((p) => `<rtept ${at(p)}/>`).join('')}</rte>`)
  }
  for (const item of items) {
    const g = item.geometry
    const path =
      g?.type === 'LineString' && item.kind !== 'route'
        ? g.coordinates
        : g?.type === 'Polygon'
          ? g.coordinates[0]
          : null
    if (!path) continue
    parts.push(
      `<trk>${label(item)}<trkseg>${path
        .map((p) => (p[2] !== undefined ? `<trkpt ${at(p)}>${ele(p)}</trkpt>` : `<trkpt ${at(p)}/>`))
        .join('')}</trkseg></trk>`,
    )
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="PGMaps" xmlns="http://www.topografix.com/GPX/1/1">' +
    (name ? `<metadata><name>${escapeXml(name)}</name></metadata>` : '') +
    parts.join('') +
    '</gpx>\n'
  )
}
