/**
 * How the plain answers name what is mapped on a block: each area by its own name, with its hectares
 * and share, never several kinds added into one figure and never a list cut short without saying so.
 *
 * DOM- and network-free.
 */
import { WINTER_RANGE_SPECIES } from '@/lib/mapApps/wildlifeLegend'
import { SLIVER_HA, type GroundFeature, type GroundInstrumentRead } from '@/lib/legal/ground/groundRecord'
import { WHOLE_SHARE_PERCENT } from '@/lib/legal/ground/landCandidates'

export const n1 = (value: number) => Number(value.toFixed(1)).toLocaleString('en-CA')
/** A figure that rounds to nothing is something all the same. */
const small = (value: number) => value > 0 && value < 0.05
export const ha = (value: number) => (small(value) ? 'under 0.1 ha' : n1(value) + ' ha')
export const pct = (value: number) => (small(value) ? 'under 0.1%' : n1(value) + '%')
/** "a, b and c". */
export const joined = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1)
/** The first few of a list, saying how many were left out. */
export const some = (items: string[], most: number) =>
  joined(items.length > most + 1 ? [...items.slice(0, most), `${items.length - most} more`] : items)
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const share = (part: number, gross: number) => Math.min(100, (100 * part) / gross)
/** Hectares with their share of the block: "3.2 ha (9.8%)". */
export const measure = (part: number, gross: number) => `${ha(part)} (${pct(share(part, gross))})`
/** A cover short of the block by less than two boundaries meeting is read as all of it. */
export const isWhole = (part: number, gross: number) => share(part, gross) >= WHOLE_SHARE_PERCENT

export interface Area {
  what: string
  ha: number
}
/**
 * The areas mapped on the block, the largest first. Records with one label are one area, and never
 * more than its layer covers, since two records can lie over the same ground.
 */
export function areasOf(
  rows: readonly GroundInstrumentRead[],
  label: (feature: GroundFeature, instrument: string) => string,
): Area[] {
  const areas: Area[] = []
  for (const row of rows) {
    const byLabel = new Map<string, number>()
    for (const f of row.features) {
      const what = label(f, row.instrument)
      byLabel.set(what, (byLabel.get(what) ?? 0) + f.overlapHa)
    }
    for (const [what, sum] of byLabel) areas.push({ what, ha: Math.min(sum, row.coveredHa) })
  }
  return areas.sort((a, b) => b.ha - a.ha)
}
const MOST = 5
/** "3.2 ha (9.8%) in Eagle Bay Park and 1 ha (3%) in …". */
export const listed = (areas: readonly Area[], gross: number, link = 'in') =>
  some(
    areas.map((a) => `${measure(a.ha, gross)} ${link} ${a.what}`),
    MOST,
  )

const valueOf = (f: GroundFeature, label: string) => f.identifiers.find((i) => i.label === label)?.value
/** The record's own number, without the layer's label in front of it. */
const numberOf = (f: GroundFeature, prefix: string) => (f.id.startsWith(prefix) ? f.id.slice(prefix.length) : f.id)

const LICENCES: Record<string, string> = {
  'woodlot-licence': 'woodlot licence ',
  'community-forest': 'community forest ',
  'first-nations-woodland-licence': 'First Nations woodland licence ',
}
/** An area-based licence by its kind and forest file. */
export const licenceName = (f: GroundFeature, instrument: string) =>
  instrument === 'tree-farm-licence'
    ? f.id.replace(/^TFL TFL ?/, 'TFL ')
    : (LICENCES[instrument] ?? '') + (valueOf(f, 'Forest file') ?? f.id)

/** Parks are named in the record's number. The record's name is only their class. */
export const protectedName = (f: GroundFeature, instrument: string) =>
  ['park', 'ecological-reserve', 'protected-area'].includes(instrument)
    ? numberOf(f, 'Protected land ')
        .toLowerCase()
        .replace(/(^|[\s(\-/.])\p{L}/gu, (c) => c.toUpperCase())
    : f.name

export const oldGrowthName = (f: GroundFeature) => numberOf(f, 'Non-legal ').replace(/^OGMA /, '')

/** Ungulates the winter range map's legend leaves out. */
const OTHER_SPECIES = [
  { code: 'M-ODVI', label: 'White-tailed deer' },
  { code: 'M-OVDA', label: 'Thinhorn sheep' },
]
/** The layer gives species as codes, one to a field or several with semicolons, some with a herd number. */
function speciesName(name: string) {
  const codes = name.split(/[;·]/).map((s) => s.trim())
  const known = codes.map((code) =>
    [...WINTER_RANGE_SPECIES, ...OTHER_SPECIES].find((s) => code.startsWith(s.code))?.label.toLowerCase(),
  )
  if (known.every((k) => k !== undefined)) return joined([...new Set(known)])
  return /^data sensitive$/i.test(name) ? 'unnamed species' : name
}
/** A habitat order by its species and number. */
export const habitatName = (f: GroundFeature) => `${speciesName(f.name)} habitat (${f.id})`

/** Each kind of land with its hectares and share, and what is left of the block. */
export function landMix(parts: readonly Area[], gross: number, rest: string) {
  const present = parts.filter((p) => p.ha >= SLIVER_HA)
  const left = Math.max(0, gross - present.reduce((sum, p) => sum + p.ha, 0))
  const mixed = share(left, gross) > 100 - WHOLE_SHARE_PERCENT
  const all = mixed ? [...present, { what: rest, ha: left }] : present
  const part = (p: Area) => `${ha(p.ha)} ${p.what} (${pct(share(p.ha, gross))})`
  return { mixed: all.length > 1, words: all.length > 1 ? `A mix: ${joined(all.map(part))}.` : `All ${all[0]?.what}.` }
}
/** ParcelMap BC's private parcels, by the owner types among them. It holds no owner's name. */
export function privateLand(parcels: GroundInstrumentRead): string {
  const types = new Set(parcels.features.map((f) => f.name.split(' · ')[0]))
  const kinds = [
    types.has('Crown Agency') && 'Crown agency',
    types.has('Local Government') && 'local government',
  ].filter((k): k is string => Boolean(k))
  const others = [...types].some((t) => t !== 'Crown Agency' && t !== 'Local Government')
  return joined([...(others || !kinds.length ? ['private'] : []), ...kinds]) + ' land'
}
