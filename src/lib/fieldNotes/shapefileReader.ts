/** Read simple zipped field layers. Never infer a CRS from coordinate magnitudes. */
import { strFromU8, unzipSync } from 'fflate'
import proj4 from 'proj4'
import { parseShp, parseDbf } from 'shpjs'
import { groupShapefileParts, SHAPEFILE_PART, shapefileLayerProblem } from '../shapefileParts'
import { attributeForm, answers, selectedLayers, type ChooseLayers } from './packageReader'
import { maxFile, maxPoints, readNotes, serializeNotes, type FieldNote } from './notebook'

const malformed = 'Use a complete 2D shapefile with a matching attribute table and projection.'
const view = (a: Uint8Array) => new DataView(a.buffer, a.byteOffset, a.length)

// Bound counts and record sizes before asking shpjs to allocate geometry and attribute arrays.
function validate(shp: Uint8Array, dbf: Uint8Array, remaining: number) {
  const data = view(shp),
    table = view(dbf)
  if (shp.length < 100 || dbf.length < 33 || data.getUint32(0) !== 9994 || data.getUint32(24) * 2 !== shp.length)
    throw Error(malformed)
  const type = data.getUint32(32, true)
  if (![1, 3, 5].includes(type)) throw Error(malformed)
  const count = table.getUint32(4, true),
    start = table.getUint16(8, true),
    row = table.getUint16(10, true)
  if (count > remaining) throw Error('Import up to 2,000 features.')
  if (
    start < 33 ||
    (start - 33) % 32 ||
    (start - 33) / 32 > 40 ||
    !row ||
    start + count * row > dbf.length ||
    dbf[start - 1] !== 13
  )
    throw Error(malformed)
  let offset = 100
  for (let i = 0; i < count; i++) {
    if (dbf[start + i * row] !== 32 || offset + 12 > shp.length || data.getUint32(offset + 8, true) !== type)
      throw Error(malformed)
    const bytes = data.getUint32(offset + 4) * 2
    if (offset + 8 + bytes > shp.length) throw Error(malformed)
    if (type === 1) {
      if (bytes !== 20) throw Error(malformed)
    } else {
      if (bytes < 48 || data.getUint32(offset + 44, true) !== 1 || data.getUint32(offset + 52, true) !== 0)
        throw Error(malformed)
      const n = data.getUint32(offset + 48, true)
      if (!n || n > maxPoints + 1 || bytes !== 48 + 16 * n) throw Error(malformed)
    }
    offset += 8 + bytes
  }
  if (offset !== shp.length) throw Error(malformed)
}

export async function readShapefiles(data: Uint8Array, newId: () => string, at: string, choose?: ChooseLayers) {
  let total = 0
  const parts = new Set<string>()
  const files = unzipSync(data, {
    filter: (f) => {
      if (!SHAPEFILE_PART.test(f.name) || f.name.startsWith('__MACOSX/')) return false
      total += f.originalSize
      const key = f.name.toLowerCase()
      if (total > maxFile || parts.size >= 256 || parts.has(key))
        throw Error('Use distinct shapefile parts up to 32 MiB unpacked.')
      parts.add(key)
      return true
    },
  })
  const { layers } = groupShapefileParts(Object.entries(files).map(([name, bytes]) => ({ name, bytes })))
  if (!layers.length) throw Error('Choose a ZIP with .shp, .dbf and .prj files. Open project ZIPs in Project files.')
  const available = layers.map((l) => {
    const prj = l.prj && l.prj.bytes.length < 65536 ? strFromU8(l.prj.bytes).trim() : ''
    let problem = shapefileLayerProblem(l) ?? (!l.dbf ? 'Missing .dbf' : undefined)
    let transform
    try {
      if (!/^(PROJCS|GEOGCS|PROJCRS|GEOGCRS)\s*\[/i.test(prj)) throw Error()
      transform = proj4(prj, 'EPSG:4326')
    } catch {
      problem ??= 'Unrecognized projection'
    }
    return { ...l, transform, problem, crs: prj.split('"')[1]?.slice(0, 80) || 'Unknown CRS' }
  })
  const selected = await selectedLayers(available, choose)
  if (!selected.size) return []
  const notes: FieldNote[] = []
  for (const layer of available) {
    if (!selected.has(layer.name)) continue
    const { shp, dbf, transform, cpg, name } = layer
    if (!shp || !dbf || !transform) throw Error(malformed)
    validate(shp.bytes, dbf.bytes, 2000 - notes.length)
    const geometry = parseShp(shp.bytes)
    const rows = parseDbf(dbf.bytes, cpg ? strFromU8(cpg.bytes) : undefined)
    if (geometry.length !== rows.length) throw Error(malformed)
    const columns = Object.keys(rows[0] ?? {})
    const form = attributeForm(name, rows, columns, newId)
    for (const [i, g] of geometry.entries()) {
      if (!g || (g.type !== 'Point' && g.type !== 'LineString' && g.type !== 'Polygon')) throw Error(malformed)
      const row = rows[i]
      for (const key of columns) {
        const value = row[key]
        if (typeof value === 'boolean') row[key] = value ? 'Yes' : 'No'
        if (value instanceof Date)
          row[key] = Number.isNaN(value.valueOf())
            ? null
            : [
                value.getFullYear(),
                String(value.getMonth() + 1).padStart(2, '0'),
                String(value.getDate()).padStart(2, '0'),
              ].join('-')
        if (typeof value === 'number' && Number.isNaN(value)) row[key] = null
      }
      const kind = g.type === 'Point' ? 'point' : g.type === 'LineString' ? 'line' : 'polygon'
      const vertices = g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : g.coordinates[0]
      if (kind === 'polygon') {
        const last = vertices.at(-1)
        if (!last || last[0] !== vertices[0][0] || last[1] !== vertices[0][1]) throw Error(malformed)
        vertices.pop()
      }
      const points = vertices.map(([x, y]) => transform.forward([x, y]) as [number, number])
      const titleKey = columns.find((k) => /^(name|title)$/i.test(k))
      notes.push({
        kind,
        points,
        id: newId(),
        at,
        title: String((titleKey && row[titleKey]) || name + ' ' + (i + 1)).slice(0, 120),
        note: '',
        submission: columns.length ? answers(row, form, columns) : undefined,
      })
    }
  }
  return readNotes(serializeNotes(notes))
}
