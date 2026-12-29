/** OGC GeoPackage 1.4 §2.1.3, Annex B. Convert supported single-part 2D features to WGS84 before editing. */
import proj4 from 'proj4'
import { crsDefinition } from '../geo/projectedCrs'
import { readNotes, serializeNotes, maxPoints, categories, type FieldNote } from './notebook'
import { validColor } from './markup'
import { library, type FieldForm, type Submission } from './forms'
type Row = Record<string, unknown>
export type Query = (sql: string) => Promise<Row[]>
const bad = 'Use a GeoPackage with 2D points, lines or single-ring polygons in WGS84 or BC Albers.'
export type ImportLayer = { name: string; crs: string; problem?: string }
export type ChooseLayers = (layers: ImportLayer[]) => Promise<string[]>
export async function selectedLayers(layers: ImportLayer[], choose?: ChooseLayers) {
  if (!layers.length || layers.length > 64 || new Set(layers.map((l) => l.name)).size !== layers.length)
    throw Error('Choose a file with 1–64 distinct feature layers.')
  if (layers.every((l) => l.problem)) throw Error(layers.map((l) => l.name + ' · ' + l.problem).join('\n'))
  const names = choose && layers.length > 1 ? await choose(layers) : layers.map((l) => l.name)
  for (const name of names) {
    const layer = layers.find((l) => l.name === name)
    if (!layer || layer.problem) throw Error(name + ' · ' + (layer?.problem ?? 'Unknown layer.'))
  }
  return new Set(names)
}
export function fieldTransform(epsg: number) {
  if (epsg === 4326) return (x: number, y: number): [number, number] => [x, y]
  if (epsg !== 3005 && epsg !== 3153 && epsg !== 3857) throw Error(bad)
  const converter = proj4(crsDefinition(epsg)!, 'EPSG:4326')
  return (x: number, y: number) => converter.forward([x, y]) as [number, number]
}
export function unpackGeometry(bytes: unknown, srs = 4326, transform = fieldTransform(srs)) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 13) throw Error(bad)
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const flags = bytes[3]
  if (
    bytes[0] !== 71 ||
    bytes[1] !== 80 ||
    bytes[2] !== 0 ||
    (flags & 252) !== 0 ||
    data.getInt32(4, !!(flags & 1)) !== srs
  )
    throw Error(bad)
  let i = flags & 2 ? 40 : 8
  if (bytes[i] !== 0 && bytes[i] !== 1) throw Error(bad)
  const little = bytes[i++] === 1
  function count() {
    const n = data.getUint32(i, little)
    i += 4
    return n
  }
  const type = count()
  if (type < 1 || type > 3 || (type === 3 && count() !== 1)) throw Error(bad)
  const n = type === 1 ? 1 : count()
  if (!n || n > maxPoints + (type === 3 ? 1 : 0) || i + 16 * n !== bytes.length) throw Error(bad)
  const points = Array.from({ length: n }, (): [number, number] => {
    const x = data.getFloat64(i, little),
      y = data.getFloat64(i + 8, little)
    i += 16
    return transform(x, y)
  })
  if (type === 3) {
    const last = points.pop()!
    if (!points.length || last[0] !== points[0][0] || last[1] !== points[0][1]) throw Error(bad)
  }
  return { points, kind: type === 1 ? ('point' as const) : type === 2 ? ('line' as const) : ('polygon' as const) }
}
const reserved = new Set([
  'fid',
  'id',
  'at',
  'kind',
  'title',
  'name',
  'note',
  'description',
  'source',
  'accuracyM',
  'category',
  'color',
  'arrow',
  'form_id',
  'form_version',
])
export function attributeForm(title: string, rows: Row[], columns: string[], newId: () => string): FieldForm {
  if (columns.length > 40) throw Error(title + ' has more than 40 attribute columns.')
  // A GIS export carries flat columns. Use the installed definition if it fits, otherwise generate an editable sheet.
  return {
    id:
      'gis_' +
      newId()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 32),
    version: 1,
    title: title.slice(0, 100),
    fields: columns.map((label, i) => ({
      id: 'field_' + i,
      label,
      type:
        rows.some((r) => typeof r[label] === 'number') &&
        rows.every((r) => r[label] == null || typeof r[label] === 'number')
          ? 'number'
          : 'text',
    })),
  }
}
export function answers(r: Row, form: FieldForm, keys: string[]): Submission {
  const data: Submission['answers'] = {}
  form.fields.forEach((q, i) => {
    const v = r[keys[i]]
    if (v == null) return
    if (typeof v !== 'string' && typeof v !== 'number') throw Error('Binary attributes cannot be edited.')
    if (q.type === 'yesno' && v !== 0 && v !== 1) throw Error('Invalid yes/no attribute.')
    data[q.id] = q.type === 'yesno' ? v === 1 : v
  })
  return { form, answers: data }
}
export async function readPackage(
  query: Query,
  newId: () => string,
  at: string,
  forms: FieldForm[] = [],
  choose?: ChooseLayers,
) {
  await query('PRAGMA trusted_schema=OFF')
  await query('PRAGMA query_only=ON')
  if ((await query('PRAGMA application_id'))[0]?.application_id !== 0x47504b47) throw Error(bad)
  const tables = new Set(
    (await query("SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE 'CREATE TABLE%' LIMIT 1024")).map(
      (t) => t.name,
    ),
  )
  if (!tables.has('gpkg_geometry_columns') || !tables.has('gpkg_contents') || !tables.has('gpkg_spatial_ref_sys'))
    throw Error(bad)
  const layers = await query(
    "SELECT g.table_name AS t,g.column_name AS c,g.srs_id AS s,g.z,g.m,r.organization AS org,r.organization_coordsys_id AS epsg,g.geometry_type_name AS geom FROM gpkg_geometry_columns g JOIN gpkg_contents a ON g.table_name=a.table_name LEFT JOIN gpkg_spatial_ref_sys r ON g.srs_id=r.srs_id WHERE a.data_type='features' LIMIT 65",
  )
  const available = layers.map(({ t, c, s, z, m, org, epsg, geom }) => {
    if (
      typeof t !== 'string' ||
      typeof c !== 'string' ||
      !tables.has(t) ||
      t.includes('\0') ||
      c.includes('\0') ||
      !Number.isInteger(s) ||
      typeof s !== 'number'
    )
      throw Error(bad)
    const supported = String(org).toUpperCase() === 'EPSG' && (epsg === 4326 || epsg === 3005 || epsg === 3153)
    const simple =
      ['POINT', 'LINESTRING', 'POLYGON', 'GEOMETRY'].includes(String(geom).toUpperCase()) && z === 0 && m === 0
    return {
      name: t,
      column: c,
      s,
      epsg,
      crs: String(org) + ':' + String(epsg),
      problem: !supported ? 'Unsupported coordinates' : !simple ? 'Requires simple 2D features' : undefined,
    }
  })
  const selected = await selectedLayers(available, choose)
  if (!selected.size) return []
  const notes: FieldNote[] = []
  const localIds = new Map<string, string | null>()
  for (const { name: t, column: c, s, epsg } of available) {
    if (!selected.has(t)) continue
    const transform = fieldTransform(Number(epsg))
    const rows = await query('SELECT * FROM "' + t.replace(/"/g, '""') + '" LIMIT ' + (2001 - notes.length))
    if (rows.length + notes.length > 2000) throw Error('Import up to 2,000 features.')
    const columns = Object.keys(rows[0] ?? {}).filter((k) => k !== c && !reserved.has(k))
    let generic: FieldForm | undefined
    for (const r of rows) {
      const g = unpackGeometry(r[c], s, transform)
      const kind = g.kind === 'line' && r.kind === 'track' ? 'track' : g.kind
      const original = library(forms).find((f) => f.id === r.form_id && f.version === r.form_version)
      const keys = original?.fields.map((q) => 'q_' + original.id + '_v' + original.version + '_' + q.id) ?? []
      const useOriginal =
        original && keys.every((k) => columns.includes(k)) && columns.every((k) => keys.includes(k) || r[k] == null)
      const submission = useOriginal
        ? answers(r, original, keys)
        : columns.length
          ? answers(r, (generic ??= attributeForm(t, rows, columns, newId)), columns)
          : undefined
      const id = newId()
      if (typeof r.id === 'string') localIds.set(r.id, localIds.has(r.id) ? null : id)
      notes.push({
        id,
        at: typeof r.at === 'string' && /^\d{4}-.*Z$/.test(r.at) ? r.at : at,
        kind,
        points: g.points,
        title: String(r.title ?? r.name ?? '') || undefined,
        note: String(r.note ?? r.description ?? ''),
        ...(kind === 'point' && r.source === 'gps'
          ? { source: 'gps' as const, accuracyM: typeof r.accuracyM === 'number' ? r.accuracyM : undefined }
          : {}),
        category: categories.find((k) => k === r.category),
        submission,
        color: validColor(r.color) ? String(r.color) : undefined,
        arrow: (kind === 'line' && r.arrow === 1) || undefined,
      })
    }
  }
  if (!notes.length) throw Error('No features in the selected layers.')
  // IDs are new on import. Never bind an inspection to a previous copy on this device.
  for (const { submission } of notes) {
    if (!submission) continue
    for (const q of submission.form.fields) {
      if (q.type !== 'related') continue
      const original = submission.answers[q.id]
      if (typeof original !== 'string') continue
      const linked = localIds.get(original)
      if (!linked) throw Error('Include a single matching record for ' + q.label + ' or open the Field GeoJSON.')
      submission.answers[q.id] = linked
    }
  }
  return readNotes(serializeNotes(notes))
}
