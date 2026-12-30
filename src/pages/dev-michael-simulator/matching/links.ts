import { assertWritableCoordinates, layerToGeoJson, type GisLayer } from '@/lib/gis/layers'
import { MAX_POINT_PAIRS, readPairs, type PointPairs } from '@/lib/photoMatching/pointPairs'
import { references, type XY } from '../core/observations'
import { FILM_DURATION } from '../core/trip'
import { clockText, replayAt } from '../core/route'
import { east, north, south, west } from './terrainElevation'

/** A reviewer may associate a detail with an area, or pair it precisely
 * enough to try a camera. Only explicit control points enter the solve. */
export type FrameLink = {
  id: string
  time: number
  title: string
  note: string
  x: number
  y: number
  point: XY
  use: 'area' | 'control' | 'check'
  /** Derived terrain positions cannot serve as independent controls. */
  projected?: boolean
}
export const inGrid = ([x, y]: XY) => x >= west && x <= east && y >= south && y <= north
export const linksAt = (links: readonly FrameLink[], time: number) =>
  links.filter((link) => Math.abs(link.time - time) < 0.00049)
export const pixelOf = ({ x, y }: Pick<FrameLink, 'x' | 'y'>, width: number, height: number): XY => [
  (x * width) / 100,
  (y * height) / 100,
]
export function userPairs(
  links: readonly FrameLink[],
  time: number,
  width: number,
  height: number,
  at: (lng: number, lat: number) => number,
): PointPairs {
  const points = linksAt(links, time).filter((link) => link.use !== 'area' && !link.projected)
  const checked = readPairs({
    pairs: points.map((link) => ({
      id: link.id,
      pixel: pixelOf(link, width, height),
      lng: link.point[0],
      lat: link.point[1],
      elevation: at(...link.point),
    })),
    off: points.filter((link) => link.use === 'check').map((link) => link.id),
  })
  return checked ?? { pairs: [], off: [] }
}

export const framePath = (time: number, id?: string) =>
  '/dev/michael-simulator?view=photos&t=' + time + (id ? '&feature=' + encodeURIComponent(id) : '')

const description =
  'Each point is a subject or a representative area. Picture x and y are percentages from the top left. Time is seconds in the supplied edit. Replay positions are estimates, never camera or tent fixes. Map context © OpenStreetMap contributors (https://www.openstreetmap.org/copyright) and USGS 3DEP.'

function feature(link: FrameLink, ref?: (typeof references)[number]) {
  const { time, id, title, note, point, x, y, use } = link
  const { lng, lat, stop } = replayAt(time)
  return {
    points: [point],
    attributes: {
      key: id,
      name: clockText(time) + ' · ' + title,
      clock: clockText(time),
      time,
      title,
      note,
      x,
      y,
      use,
      builtIn: !!ref,
      projected: link.projected || undefined,
      anchor: ref?.id,
      place: ref?.place,
      confidence: ref?.kind,
      group: ref?.group,
      image: ref ? 'frames/' + time + '.jpg' : undefined,
      source: ref?.map.url,
      sourceName: ref?.map.label,
      replayStop: stop.id,
      replayLon: lng,
      replayLat: lat,
      pgmaps: framePath(time, ref?.key),
    },
  }
}

export function linkLayer(links: readonly FrameLink[]): GisLayer {
  return {
    name: 'michael_frames',
    title: 'Nevada frame links',
    description,
    geometry: 'point',
    fields: [
      ...[
        'key',
        'name',
        'title',
        'note',
        'clock',
        'use',
        'anchor',
        'place',
        'confidence',
        'group',
        'image',
        'source',
        'sourceName',
        'replayStop',
        'pgmaps',
      ].map((name) => ({ name, type: 'text' as const })),
      ...['time', 'x', 'y', 'replayLon', 'replayLat'].map((name) => ({ name, type: 'real' as const })),
      { name: 'builtIn', type: 'boolean' },
      { name: 'projected', type: 'boolean' },
    ],
    features: [
      ...references.map((ref) => feature({ ...ref, id: ref.key, use: 'area' }, ref)),
      ...links.map((link) => feature(link)),
    ],
  }
}

/** Readable by GIS tools and this frame browser. No blob URL, device paths
 * or pictures. Subject, approximate replay and camera are separate. */
export function linkFile(links: readonly FrameLink[]) {
  const layer = linkLayer(links)
  assertWritableCoordinates(layer)
  const collection = layerToGeoJson(layer)
  for (const item of collection.features) item.id = item.properties?.key
  return JSON.stringify({ ...collection, pgmaps: 'nevada-frame-links-v1', description }, null, 2)
}
export function importLinks(text: string) {
  const file = JSON.parse(text)
  if (
    file?.pgmaps !== 'nevada-frame-links-v1' ||
    file.type !== 'FeatureCollection' ||
    !Array.isArray(file.features) ||
    file.features.length > 2500
  )
    throw Error('Choose a Nevada frame links GeoJSON file from this tool.')
  const ids = new Set<string>()
  const links: FrameLink[] = []
  for (const f of file.features) {
    const p = f?.properties
    if (p?.builtIn === true) continue
    const coords = f?.geometry?.coordinates
    if (
      !p ||
      f.type !== 'Feature' ||
      f.geometry?.type !== 'Point' ||
      !Array.isArray(coords) ||
      coords.length !== 2 ||
      !coords.every(Number.isFinite) ||
      !inGrid([coords[0], coords[1]]) ||
      typeof f.id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,60}$/.test(f.id) ||
      ids.has(f.id) ||
      f.id.startsWith('ref-') ||
      ![p.time, p.x, p.y].every(Number.isFinite) ||
      p.time < 0 ||
      p.time > FILM_DURATION ||
      Math.round(p.time * 1000) / 1000 !== p.time ||
      Math.min(p.x, p.y) < 0 ||
      Math.max(p.x, p.y) > 100 ||
      typeof p.title !== 'string' ||
      !p.title.trim() ||
      p.title.length > 100 ||
      typeof p.note !== 'string' ||
      p.note.length > 500 ||
      (p.projected != null && (typeof p.projected !== 'boolean' || (p.projected && p.use !== 'area'))) ||
      !['area', 'control', 'check'].includes(p.use)
    )
      throw Error('One of the frame links is invalid. Your current links are unchanged.')
    ids.add(f.id)
    links.push({
      time: p.time,
      id: f.id,
      title: p.title,
      note: p.note,
      x: p.x,
      y: p.y,
      use: p.use,
      ...(p.projected ? { projected: true } : {}),
      point: [coords[0], coords[1]],
    })
  }
  checkCounts(links)
  return links
}

function checkCounts(links: readonly FrameLink[]) {
  if (links.length > 2000) throw Error('This tab can hold up to 2,000 personal marks.')
  const seen = new Map<number, number>()
  for (const { time, use } of links) {
    if (use === 'area') continue
    const n = (seen.get(time) ?? 0) + 1
    if (n > MAX_POINT_PAIRS) throw Error('One frame has more than ' + MAX_POINT_PAIRS + ' fit and check points.')
    seen.set(time, n)
  }
}

export function mergeLinks(links: readonly FrameLink[], addition: readonly FrameLink[]) {
  // Repeated imports are idempotent. Keep later edits with the same id.
  const out = [...links]
  for (const link of addition) {
    if (!out.some((l) => l.id === link.id)) out.push(link)
  }
  checkCounts(out)
  return out
}
