/** OGC GeoPackage 1.4 §2.1.3, Annex B. Only single 2D WGS84 features are editable. */
import { readNotes, serializeNotes, maxPoints, categories, type FieldNote } from './notebook'
import { validColor } from './markup'
import { library, type FieldForm, type Submission } from './forms'
type Row = Record<string, unknown>
export type Query = (sql: string) => Promise<Row[]>
const bad = 'Use a WGS84 GeoPackage with 2D points, lines or single-ring polygons.'
export function unpackGeometry(bytes: unknown) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 13) throw Error(bad)
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const flags = bytes[3]
  if (
    bytes[0] !== 71 ||
    bytes[1] !== 80 ||
    bytes[2] !== 0 ||
    (flags & 252) !== 0 ||
    data.getInt32(4, !!(flags & 1)) !== 4326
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
    return [x, y]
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
function answers(r: Row, form: FieldForm, keys: string[]): Submission {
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
export async function readPackage(query: Query, newId: () => string, at: string, forms: FieldForm[] = []) {
  await query('PRAGMA trusted_schema=OFF')
  await query('PRAGMA query_only=ON')
  if ((await query('PRAGMA application_id'))[0]?.application_id !== 0x47504b47) throw Error(bad)
  const tables = new Set(
    (await query("SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE 'CREATE TABLE%' LIMIT 1024")).map(
      (t) => t.name,
    ),
  )
  if (!tables.has('gpkg_geometry_columns') || !tables.has('gpkg_contents')) throw Error(bad)
  const layers = await query(
    "SELECT g.table_name AS t,g.column_name AS c,g.srs_id AS s,g.z,g.m FROM gpkg_geometry_columns g JOIN gpkg_contents a ON g.table_name=a.table_name WHERE a.data_type='features' LIMIT 65",
  )
  if (!layers.length || layers.length > 64) throw Error(bad)
  const notes: FieldNote[] = []
  for (const { t, c, s, z, m } of layers) {
    if (
      typeof t !== 'string' ||
      typeof c !== 'string' ||
      !tables.has(t) ||
      t.includes('\0') ||
      s !== 4326 ||
      z !== 0 ||
      m !== 0
    )
      throw Error(bad)
    const rows = await query('SELECT * FROM "' + t.replace(/"/g, '""') + '" LIMIT ' + (2001 - notes.length))
    if (rows.length + notes.length > 2000) throw Error('Import up to 2,000 features.')
    const columns = Object.keys(rows[0] ?? {}).filter((k) => k !== c && !reserved.has(k))
    // A GIS export carries flat columns. Use the installed definition if it fits, otherwise generate an editable sheet.
    const generic: FieldForm = {
      id:
        'gis_' +
        newId()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 32),
      version: 1,
      title: t,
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
    for (const r of rows) {
      const g = unpackGeometry(r[c])
      const kind = g.kind === 'line' && r.kind === 'track' ? 'track' : g.kind
      const original = library(forms).find((f) => f.id === r.form_id && f.version === r.form_version)
      const keys = original?.fields.map((q) => 'q_' + original.id + '_v' + original.version + '_' + q.id) ?? []
      const useOriginal =
        original && keys.every((k) => columns.includes(k)) && columns.every((k) => keys.includes(k) || r[k] == null)
      const submission = useOriginal
        ? answers(r, original, keys)
        : columns.length
          ? answers(r, generic, columns)
          : undefined
      notes.push({
        id: newId(),
        at: typeof r.at === 'string' && /^\d{4}-.*Z$/.test(r.at) ? r.at : at,
        kind,
        points: g.points,
        title: String(r.title ?? r.name ?? '') || undefined,
        note: String(r.note ?? r.description ?? ''),
        category: categories.find((k) => k === r.category),
        submission,
        color: validColor(r.color) ? String(r.color) : undefined,
        arrow: (kind === 'line' && r.arrow === 1) || undefined,
      })
    }
  }
  return readNotes(serializeNotes(notes))
}
