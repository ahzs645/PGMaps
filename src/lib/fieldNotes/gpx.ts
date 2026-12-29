import { DOMParser, onErrorStopParsing, type Element } from '@xmldom/xmldom'
import type { LngLat } from '@/lib/geo/mapSketch'
import { maxPoints, type FieldNote } from './notebook'

function children(node: Element, name: string) {
  return Array.from(node.childNodes).filter(
    (e): e is Element =>
      e.nodeType === 1 && (e as Element).localName === name && (e as Element).namespaceURI === node.namespaceURI,
  )
}
const content = (e: Element, name: string) => children(e, name)[0]?.textContent?.trim()
function decimal(v?: string | null) {
  if (!v || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()) || !Number.isFinite(Number(v)))
    throw Error('Check the GPX coordinates and elevations.')
  return Number(v)
}
function point(e: Element): LngLat {
  return [decimal(e.getAttribute('lon')), decimal(e.getAttribute('lat'))]
}
function sample(e: Element) {
  const t = content(e, 'time'),
    z = content(e, 'ele')
  if (t && !Number.isFinite(Date.parse(t))) throw Error('Invalid GPX timestamp.')
  return { ...(t ? { time: new Date(t).toISOString() } : {}), ...(z ? { elevationM: decimal(z) } : {}) }
}
function gpxRoot(text: string, mostMb: number) {
  if (text.length > mostMb * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(text))
    throw Error(`Use GPX up to ${mostMb} MB without document types or entities.`)
  const root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(text, 'application/xml').documentElement
  if (root?.localName !== 'gpx') throw Error('Choose a GPX file.')
  return root
}

/** Every timed fix of a file's tracks, in order of time. For reading a day, which has far more points than a note may keep. */
export function gpxFixes(text: string): { points: LngLat[]; fixes: { time: string; elevationM?: number }[] } {
  const read = children(gpxRoot(text, 16), 'trk')
    .flatMap((track) => children(track, 'trkseg'))
    .flatMap((segment) => children(segment, 'trkpt'))
    .flatMap((each) => {
      const { time, elevationM } = sample(each)
      return time ? [{ point: point(each), fix: { time, ...(elevationM !== undefined && { elevationM }) } }] : []
    })
    .sort((a, b) => a.fix.time.localeCompare(b.fix.time))
  return { points: read.map((each) => each.point), fixes: read.map((each) => each.fix) }
}

/** Keep segment boundaries. A receiver outage must not become a straight line in the log. */
export function readGpx(
  text: string,
  newId: () => string,
  at: string,
  /** Told which item of the file each note is from: the segments of one track share it. */
  from?: (note: FieldNote, item: Element) => void,
) {
  const root = gpxRoot(text, 6)
  const notes: FieldNote[] = []
  function add(item: Element, path: Element[], kind: FieldNote['kind']) {
    if (!path.length || path.length > maxPoints || notes.length >= 2000)
      throw Error('Use up to 2,000 GPX items and 5,000 points per segment.')
    const fixes = path.map(sample)
    notes.push({
      id: newId(),
      at: fixes[0].time ?? at,
      title: content(item, 'name'),
      note: content(item, 'desc') ?? '',
      kind,
      points: path.map(point),
      ...(kind === 'track' && fixes.some((v) => v.time || v.elevationM !== undefined) ? { fixes } : {}),
    })
    from?.(notes[notes.length - 1], item)
  }
  for (const p of children(root, 'wpt')) add(p, [p], 'point')
  for (const route of children(root, 'rte')) add(route, children(route, 'rtept'), 'line')
  for (const track of children(root, 'trk'))
    for (const seg of children(track, 'trkseg')) add(track, children(seg, 'trkpt'), 'track')
  return notes
}
