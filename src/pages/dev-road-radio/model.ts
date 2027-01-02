import { z } from 'zod'

const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
const url = z.url({ protocol: /^https$/ })
const str = z.string().min(1)
const optional = str.optional()
const ring = point.array().min(4)
const polygon = ring.array().min(1)
const properties = {
  sheet: z.number().int().positive(),
  district: str,
  kind: str,
  channel: str,
  status: z.enum(['Planning only', 'Conflict', 'Proposed']),
  alternate: optional,
}

/** Map text stays separate from named records. A shared channel or district cannot locate a road. */
const catalogue = z.object({
  version: z.literal(1),
  checked: z.iso.date(),
  sources: z.record(str, z.object({ title: str, url })),
  districts: z.array(
    z.object({
      code: str,
      name: str,
      geometry: z.discriminatedUnion('type', [
        z.object({ type: z.literal('Polygon'), coordinates: polygon }),
        z.object({ type: z.literal('MultiPolygon'), coordinates: polygon.array().min(1) }),
      ]),
    }),
  ),
  federal: z.object({ revised: z.iso.date(), system: str, bandwidthKHz: z.number(), maxWatts: z.number() }),
  channels: z.array(z.object({ code: str, mhz: z.string().regex(/^\d{3}\.\d{3}$/), exclusion: z.string(), role: str })),
  sheets: z.array(
    z.object({
      id: z.number().int().positive(),
      name: str,
      districts: str.array().min(1),
      date: str,
      region: str,
      note: str,
      url,
      notices: url.array(),
      alternate: z.union([url, z.literal('')]),
    }),
  ),
  entries: z.array(
    z.object({
      ...properties,
      name: str,
      evidence: str,
      note: optional,
      printed: z
        .string()
        .regex(/^\d{3}(\.\d+)?$/)
        .optional(),
    }),
  ),
  labels: z.array(
    z.object({
      ...properties,
      id: str,
      name: optional,
      point,
      page: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]),
      manual: z.boolean().optional(),
    }),
  ),
  calls: z.array(z.object({ source: str, title: str, detail: str })),
  signs: z.array(z.object({ name: str, form: str, url })),
  history: z.array(z.object({ period: str, event: str, summary: str, sources: str.array() })),
  archiveSheet: z.number(),
  codes: z.array(z.object({ name: str, code: str, printed: str })),
  roads: z.array(z.object({ name: z.string(), number: z.string(), main: z.string(), branch: z.string() })),
})
export type Catalogue = z.infer<typeof catalogue>
export type Sheet = Catalogue['sheets'][number]
export type Channel = Catalogue['channels'][number]
export type Point = z.infer<typeof point>
export type District = Catalogue['districts'][number]
export type RecordRow = {
  id: string
  name: string
  district: string
  kind: string
  channel: string
  status: 'Planning only' | 'Conflict' | 'Proposed' | 'Personal note'
  sheet?: Sheet
  date: string
  point?: Point
  evidence: string
  note?: string
  alternate?: string
  printed?: string
}

function indexBy<T, K>(list: T[], key: (value: T) => K) {
  const index = new Map(list.map((value) => [key(value), value]))
  if (index.size !== list.length) throw Error('Duplicate key in the road radio catalogue.')
  return index
}

export function readCatalogue(input: unknown) {
  const data = catalogue.parse(input)
  const channels = indexBy(data.channels, (c) => c.code)
  const districts = indexBy(data.districts, (d) => d.code)
  const sheets = indexBy(data.sheets, (s) => s.id)
  const archive = sheets.get(data.archiveSheet)
  if (
    !archive ||
    data.sheets.some((s) => s.districts.length !== s.notices.length || s.districts.some((k) => !districts.has(k)))
  )
    throw Error('Unknown district or archive sheet.')
  const refs = [
    'ised',
    'safety',
    'maps',
    'local',
    'radio',
    'legal',
    'licence',
    'signs',
    'source',
    'q',
    'faq',
    ...data.history.flatMap((h) => h.sources),
    ...data.calls.map((c) => c.source),
  ]
  if (refs.some((k) => !Object.hasOwn(data.sources, k))) throw Error('Missing reference in the radio guide.')
  function resolve(row: Catalogue['entries'][number] | Catalogue['labels'][number]) {
    const sheet = sheets.get(row.sheet)
    if (
      !sheet?.districts.includes(row.district) ||
      !row.channel.startsWith('RR-') ||
      !channels.has(row.channel) ||
      (row.alternate && (!row.alternate.startsWith('RR-') || !channels.has(row.alternate) || !sheet.alternate))
    )
      throw Error('Unresolved radio entry on sheet ' + row.sheet)
    const mismatch = 'printed' in row && row.printed && Number(row.printed) !== Number(channels.get(row.channel)?.mhz)
    if ((row.alternate || mismatch) && row.status !== 'Conflict')
      throw Error('Unflagged radio conflict on sheet ' + row.sheet)
    return sheet
  }
  const entries: RecordRow[] = data.entries
    .map((r) => {
      const sheet = resolve(r)
      return {
        ...r,
        id: ['name', r.sheet, r.district, r.name, r.channel].join('/'),
        date: sheet.date,
        sheet,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en-CA', { numeric: true }))
  const labels: RecordRow[] = data.labels.map((r) => {
    const sheet = resolve(r)
    return {
      ...r,
      sheet,
      date: sheet.date,
      name: r.name || sheet.name + ' · ' + r.kind.toLowerCase(),
      evidence:
        (r.manual ? 'Manual label' : 'Printed label') +
        ' ' +
        r.id +
        ' · ' +
        r.page[0] +
        '% across, ' +
        r.page[1] +
        '% down the PDF',
    }
  })
  const records = indexBy([...entries, ...labels], (r) => r.id)
  return { data, channels, districts, sheets, archive, entries, labels, records }
}
export type Atlas = ReturnType<typeof readCatalogue>
export function printedMismatch(atlas: Atlas, row: RecordRow) {
  return !!row.printed && Number(row.printed) !== Number(atlas.channels.get(row.channel)?.mhz)
}

/** Cross-link only exact, unambiguous matches. The name record never inherits the coordinates. */
export function printedLabel(labels: RecordRow[], row: RecordRow) {
  if (row.point || !row.sheet) return
  const hits = labels.filter(
    (p) =>
      p.sheet === row.sheet &&
      p.district === row.district &&
      p.name === row.name &&
      p.channel === row.channel &&
      p.alternate === row.alternate &&
      p.status === row.status,
  )
  if (hits.length === 1) return hits[0]
}
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(rr|ld)[ -]*0?(\d+)\b/g, '$1$2')
    .replace(/[^a-z0-9.]/g, '')
export const channelMatches = (c: Channel, value: string) => {
  const q = normalize(value)
  return /^(rr|ld)\d+$/.test(q)
    ? normalize(c.code) === q
    : [c.code, c.mhz, c.exclusion, c.role].some((t) => normalize(t).includes(q))
}
export type Filters = { district: string; sheet: string; channel: string; review: string; q: string }
export const all: Filters = { district: '', sheet: '', channel: '', review: '', q: '' }

export function matches(atlas: Atlas, f: Filters) {
  const q = normalize(f.q)
  return (r: RecordRow) => {
    if (
      (f.district && r.district !== f.district) ||
      (f.sheet && String(r.sheet?.id) !== f.sheet) ||
      (f.channel && f.channel !== r.channel && f.channel !== r.alternate) ||
      (f.review && r.status !== f.review)
    )
      return false
    if (!q) return true
    if (/^(rr|ld)\d+$/.test(q)) return [r.channel, r.alternate].some((c) => c && normalize(c) === q)
    return [
      r.name,
      r.id,
      r.district,
      atlas.districts.get(r.district)?.name,
      r.sheet?.name,
      r.kind,
      r.channel,
      r.alternate,
      atlas.channels.get(r.channel)?.mhz,
      r.alternate && atlas.channels.get(r.alternate)?.mhz,
      r.printed,
    ].some((t) => t && normalize(t).includes(q))
  }
}

export const palette = {
  Road: '#006d77',
  Area: '#ba6506',
  Conflict: '#c32e46',
  Proposed: '#8356bb',
  'Personal note': '#2563eb',
}
export function category(r: RecordRow): keyof typeof palette {
  return r.status === 'Planning only' ? (r.kind.startsWith('Road') ? 'Road' : 'Area') : r.status
}
export function pointSource(rows: RecordRow[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: rows.flatMap((r) =>
      r.point
        ? [
            {
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: r.point },
              properties: { id: r.id, category: category(r) },
            },
          ]
        : [],
    ),
  }
}
export function districtSource(districts: District[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: districts.map((d) => ({
      type: 'Feature',
      geometry: d.geometry,
      properties: { id: d.code, name: d.name },
    })),
  }
}

export const notebookKey = 'pgmaps-road-radio-notes-v1'
const note = z
  .object({
    id: z.string().regex(/^note-[a-zA-Z0-9-]{1,80}$/),
    name: z.string().trim().min(1).max(160),
    channel: str,
    district: str,
    date: z.iso.date(),
    note: z.string().trim().min(1).max(500),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    finding: z
      .enum([
        'Unverified',
        'Matches map',
        'Different channel',
        'Missing sign',
        'Gate or closure',
        'Deactivated',
        'Overgrown',
      ])
      .optional(),
    sign: z
      .string()
      .regex(/^[a-z0-9-]+(\/[a-z0-9-]+)?$/)
      .max(100)
      .optional(),
    photo: z
      .string()
      .max(180000)
      .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/)
      .optional(),
    fromKm: z.number().min(0).max(9999).optional(),
    toKm: z.number().min(0).max(9999).optional(),
    point: z.tuple([z.number().min(-140).max(-113), z.number().min(47).max(61)]).optional(),
  })
  .strict()
export type Note = z.infer<typeof note>
const notebook = z.object({ version: z.literal(1), notes: note.array().max(1000) }).strict()
export function readNotes(raw: unknown, atlas: Atlas): Note[] {
  const result = notebook.safeParse(raw)
  if (!result.success)
    throw Error(
      'Check the road, date, source note and coordinate pair. Use a version 1 notebook with up to 1,000 notes in B.C.',
    )
  const { notes } = result.data
  for (const n of notes)
    if (!atlas.districts.has(n.district) || !atlas.channels.has(n.channel) || !n.channel.startsWith('RR-'))
      throw Error('Choose a listed district and RR channel.')
  if (notes.some((n) => n.toKm != null && (n.fromKm == null || n.fromKm > n.toKm)))
    throw Error('Start kilometre must be at or before the end.')
  indexBy(notes, (n) => n.id)
  return notes
}
export const asRow = (n: Note): RecordRow => ({
  ...n,
  kind: 'Observation',
  status: 'Personal note',
  evidence: 'Unverified observation',
})
export function mergeNotes(previous: Note[], incoming: Note[]) {
  const byId = indexBy(previous, (n) => n.id)
  for (const n of incoming) {
    const exists = byId.get(n.id)
    if (exists && JSON.stringify(exists) !== JSON.stringify(n))
      throw Error('This ID has different notes. Review the file before importing.')
    byId.set(n.id, n)
  }
  if (byId.size > 1000) throw Error('A notebook can hold up to 1,000 notes.')
  return [...byId.values()]
}
