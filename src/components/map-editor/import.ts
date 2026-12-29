import { readShareFile } from '@/lib/share/envelope'
import { unzipSync } from 'fflate'
import { coords, newArticle, newMarker, newPath, newArea, type LngLat, type Studio, type Item, kind } from './document'
import { inBox } from './geometry'
import { places } from './services'
export type Sheet = { name: string; rows: Record<string, string>[] }
export type Options = {
  label: string
  note: string
  lng: string
  lat: string
  address: string
  box?: [LngLat, LngLat]
  match: boolean
}
export function defaults(sheet: Sheet): Options {
  const names = Object.keys(sheet.rows[0] ?? {})
  const find = (pattern: RegExp) => names.find((k) => pattern.test(k)) || ''
  return {
    label: find(/^(label|name|title)$/i),
    note: find(/^(description|note|article|text)$/i),
    lng: find(/^(x|lng|lon|longitude)$/i),
    lat: find(/^(y|lat|latitude)$/i),
    address: find(/^(address|place|name)$/i),
    match: false,
  }
}
export async function readData(file: File) {
  const ext = file.name.split('.').pop()!.toLowerCase()
  if (file.size > 10485760 && ext !== 'json') throw Error('Choose one file up to 10 MB.')
  if (ext === 'xlsx') {
    const Excel = await import('exceljs')
    const book = new Excel.Workbook()
    await book.xlsx.load(await file.arrayBuffer())
    const sheets: Sheet[] = book.worksheets.map((ws) => {
      const headers = ws.getRow(1)
      const rows: Sheet['rows'] = []
      ws.eachRow((row, i) => {
        if (i === 1) return
        const values: Record<string, string> = {}
        headers.eachCell((cell, col) => {
          values[cell.text] = row.getCell(col).text
        })
        rows.push(values)
      })
      return { name: ws.name, rows }
    })
    return { sheets }
  }
  if (ext === 'pdf') {
    const pdf = await import('pdfjs-dist')
    pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    const task = pdf.getDocument({ data: await file.arrayBuffer() })
    try {
      const reader = await task.promise
      const texts = []
      for (let n = 1; n <= reader.numPages; n++) {
        const page = await reader.getPage(n)
        const text = await page.getTextContent()
        texts.push(text.items.map((i) => ('str' in i ? i.str : '')).join(' '))
      }
      return { text: texts.join('\n\n') }
    } finally {
      await task.destroy()
    }
  }
  let text = ''
  if (ext === 'kmz') {
    const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) => f.originalSize <= 10485760 && /\.kml$/i.test(f.name),
    })
    const data = Object.values(archive)[0]
    if (!data) throw Error('No KML document in this archive.')
    text = new TextDecoder().decode(data)
  } else text = await file.text()
  if (['kml', 'kmz', 'gpx'].includes(ext)) {
    const xml = new DOMParser().parseFromString(text, 'application/xml')
    if (xml.querySelector('parsererror')) throw Error('Invalid XML document.')
    const { kml, gpx } = await import('@tmcw/togeojson')
    const data = ext === 'gpx' ? gpx(xml) : kml(xml)
    const geo: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: data.features.filter((f): f is GeoJSON.Feature => f.geometry !== null),
    }
    return { geo }
  }
  if (['geojson', 'json'].includes(ext) || text.trim().startsWith('{')) {
    const obj = JSON.parse(text)
    if (obj.kind === 'map-design') return { doc: readShareFile(text).data }
    if (obj.studio) return { doc: obj as unknown }
    if (file.size > 10485760) throw Error('Geographic file exceeds 10 MB.')
    return { geo: obj as GeoJSON.GeoJSON }
  }
  if (['csv', 'tsv'].includes(ext)) {
    const papa = (await import('papaparse')).default
    const result = papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true })
    if (result.errors.length) throw Error('Check the header and number of fields in the table.')
    return { sheets: [{ name: file.name, rows: result.data }] }
  }
  return { text }
}
export async function tableItems(sheet: Sheet, options: Options) {
  const out: Item[] = []
  const geocode = !options.lng || !options.lat
  if (geocode && (!options.address || sheet.rows.length > 25))
    throw Error('Choose coordinate fields or an address column with up to 25 rows.')
  for (const row of sheet.rows) {
    const place = row[options.address]
    const xy = geocode
      ? place
        ? (await places(place, options.box))[0]?.lngLat
        : null
      : row[options.lng]?.trim() && row[options.lat]?.trim()
        ? [Number(row[options.lng]), Number(row[options.lat])]
        : null
    if (geocode) await new Promise((done) => setTimeout(done, 1050))
    const pos = coords.safeParse(xy)
    if (pos.success && inBox(pos.data, options.box))
      out.push(newMarker(pos.data, { label: row[options.label] || '', note: row[options.note] || '' }))
  }
  return out
}

export function fromGeoJSON(geo: GeoJSON.GeoJSON, options: Options) {
  const out: Item[] = []
  function add(g: GeoJSON.GeoJSON | null, props: GeoJSON.GeoJsonProperties = {}) {
    if (!g) return
    const p = props ?? {}
    const values = {
      label: String(p[options.label] ?? p.name ?? p.title ?? ''),
      note: String(p[options.note] ?? p.description ?? ''),
    }
    const paint = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined)
    const fill = paint(p.fill || p['marker-color']),
      stroke = paint(p.stroke)
    const pair = (xy: GeoJSON.Position) => coords.parse(xy.slice(0, 2))
    const keep = (points: LngLat[]) => points.every((pt) => inBox(pt, options.box))
    const addPoint = (xy: GeoJSON.Position) => {
      const pos = pair(xy)
      if (keep([pos])) out.push(newMarker(pos, { ...values, color1: fill }))
    }
    const addLine = (xy: GeoJSON.Position[]) => {
      const pts = xy.map(pair)
      if (keep(pts)) out.push(newPath(pts, { ...values, fillColors: stroke ? [stroke] : undefined }))
    }
    const addPoly = (xy: GeoJSON.Position[][]) => {
      const [pts, ...holes] = xy.map((line) => {
        const ring = line.map(pair)
        if (ring[0]?.join() === ring[ring.length - 1]?.join()) ring.pop()
        return ring
      })
      if (keep(pts))
        out.push(newArea(pts, { ...values, holes, fill, stroke, type: holes.length ? 'polygon-hole' : 'polygon' }))
    }
    switch (g.type) {
      case 'FeatureCollection':
        g.features.forEach((f) => add(f))
        break
      case 'Feature':
        add(g.geometry, g.properties)
        break
      case 'GeometryCollection':
        g.geometries.forEach((v) => add(v, props))
        break
      case 'Point':
        addPoint(g.coordinates)
        break
      case 'MultiPoint':
        g.coordinates.forEach(addPoint)
        break
      case 'LineString':
        addLine(g.coordinates)
        break
      case 'MultiLineString':
        g.coordinates.forEach(addLine)
        break
      case 'Polygon':
        addPoly(g.coordinates)
        break
      case 'MultiPolygon':
        g.coordinates.forEach(addPoly)
        break
    }
  }
  add(geo)
  return out
}
export function appendItems(s: Studio, items: Item[], match: boolean) {
  const next = { ...s, markers: [...s.markers], paths: [...s.paths], areas: [...s.areas] }
  for (const item of items) {
    const k = kind(item)
    if (match) {
      const style = s.styles.find((v) => v.kind === k && v.style.type === item.type)
      if (style) Object.assign(item, style.style, { styleId: style.id })
    }
    if ('lngLat' in item) next.markers.push(item)
    else if ('holes' in item) next.areas.push(item)
    else next.paths.push(item)
  }
  return next
}
export const textArticle = (text: string) =>
  newArticle({
    title: text
      .split('\n')[0]
      .replace(/^#+\s*/, '')
      .slice(0, 100),
    body: text,
  })
