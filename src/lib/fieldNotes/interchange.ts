import { readGpx } from './gpx'
import { toField } from './roadExchange'
import { maxFile, largeFile, readNotes, serializeNotes, type FieldNote } from './notebook'
import { validColor } from './markup'
import { isTcxText, tcxTracks, watchNotes } from './watch'

/** Import only the map notes of a road plan. No engineering data, terrain or links are evaluated. */
export function openMappingFile(text: string, newId: () => string, at: string): FieldNote[] {
  if (text.length > maxFile) throw Error(largeFile)
  if (isTcxText(text)) return readNotes(serializeNotes(watchNotes(tcxTracks(text), newId, at)))
  if (text.trimStart().startsWith('<')) return readNotes(serializeNotes(readGpx(text, newId, at)))
  const raw = JSON.parse(text)
  if (raw?.pgmaps !== undefined) return readNotes(text)
  if (raw?.schema === 'pgmaps-road-project-v1') {
    if (raw.terrain?.localPlane) throw Error('Local plan coordinates cannot be used on a geographic map.')
    return toField(raw.notes ?? [])
  }
  const fc = raw
  if (
    fc?.type !== 'FeatureCollection' ||
    !Array.isArray(fc.features) ||
    !fc.features.length ||
    fc.features.length > 2000
  )
    throw Error('Choose a GeoJSON feature collection or a Road Design project with map notes.')
  const features = fc.features.map((f: GeoJSON.Feature) => {
    const props = f?.properties ?? {}
    const g = f?.geometry
    const kind =
      g?.type === 'Point'
        ? 'point'
        : g?.type === 'LineString'
          ? props.kind === 'track'
            ? 'track'
            : 'line'
          : g?.type === 'Polygon'
            ? 'polygon'
            : null
    if (!kind) throw Error('Import only simple points, lines or polygons in WGS84.')
    const title = props.name ?? props.title
    const note = props.text ?? props.note ?? props.description
    return {
      type: f.type,
      geometry: g,
      id: newId(),
      properties: {
        at,
        kind,
        title: typeof title === 'string' ? title : undefined,
        note: typeof note === 'string' ? note : '',
        color: validColor(props.color) ? props.color : undefined,
        arrow: (kind === 'line' && props.arrow === true) || undefined,
      },
    }
  })
  return readNotes(JSON.stringify({ type: 'FeatureCollection', pgmaps: 'pgmaps-field-notes/v1', features }))
}

/** No opaque form or photo blobs in GIS columns. Qualify each answer by form and version. */
export function gisCollection(notes: FieldNote[]): GeoJSON.FeatureCollection {
  const stripped = notes.map(({ id, at, points, kind, title, note, category, source, accuracyM }) => ({
    id,
    at,
    points,
    kind,
    title,
    note,
    category,
    source,
    accuracyM,
  }))
  const fc: GeoJSON.FeatureCollection = JSON.parse(serializeNotes(stripped))
  fc.features.forEach((f, i) => {
    const n = notes[i]
    const s = n.submission
    const p = f.properties!
    if (n.color) p.color = n.color
    if (n.arrow) p.arrow = true
    if (!s) return
    p.form_id = s.form.id
    p.form_version = s.form.version
    for (const q of s.form.fields) p['q_' + s.form.id + '_v' + s.form.version + '_' + q.id] = s.answers[q.id] ?? null
  })
  return fc
}

const escape = (s: string) =>
  s
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
export function gpx(notes: FieldNote[]) {
  const coords = ([x, y]: number[]) => 'lat="' + y.toFixed(8) + '" lon="' + (x === 180 ? -180 : x).toFixed(8) + '"'
  const xml = (n: FieldNote) => {
    const label =
      '<name>' + escape(n.title || n.kind) + '</name><desc>' + escape(n.note) + '</desc><type>' + n.kind + '</type>'
    if (n.kind === 'point') return '<wpt ' + coords(n.points[0]) + '><time>' + n.at + '</time>' + label + '</wpt>'
    const path = n.kind === 'polygon' ? [...n.points, n.points[0]] : n.points
    return (
      '<trk>' +
      label +
      '<trkseg>' +
      path
        .map((p, i) => {
          const sample = n.fixes?.[i]
          const content =
            (sample?.elevationM !== undefined ? '<ele>' + sample.elevationM.toFixed(3) + '</ele>' : '') +
            (sample?.time ? '<time>' + escape(sample.time) + '</time>' : '')
          return '<trkpt ' + coords(p) + (content ? '>' + content + '</trkpt>' : '/>')
        })
        .join('') +
      '</trkseg></trk>'
    )
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="PGMaps Field" xmlns="http://www.topografix.com/GPX/1/1">' +
    notes
      .filter((n) => n.kind === 'point')
      .map(xml)
      .join('') +
    notes
      .filter((n) => n.kind !== 'point')
      .map(xml)
      .join('') +
    '</gpx>'
  )
}
