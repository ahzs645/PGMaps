/**
 * Files of polygons, read as GeoJSON (`readFiles.ts`), as blocks or as baseline disturbances. Nothing
 * is classified by its geometry: the planner says which kind of file it is by the command they use. A year the file does not give is
 * assumed and marked as assumed (`editor-default`), never invented quietly.
 *
 * DOM- and network-free.
 */
import { object } from '@/lib/jsonGuards'
import { addBlock, addDisturbance, groupByLicence, setEntry } from './edits'
import { QUARTERS, type Offer, type Quarter } from './sales'
import type { Position } from 'geojson'
import { disturbanceKinds, parseShape, YEAR_RANGE, type DisturbanceKind, type Plan, type Shape } from './plan'

function featuresOf(data: unknown) {
  const root = object(data, 'file')
  if (root.format) throw Error('This is a saved plan. Use Open a plan instead.')
  const features =
    root.type === 'Feature'
      ? [root]
      : root.type === 'FeatureCollection' && Array.isArray(root.features)
        ? root.features
        : null
  if (!features?.length) throw Error('The file has no GeoJSON features.')
  return features.map((f, i) => {
    const feature = object(f, `feature ${i + 1}`)
    const properties = (
      feature.properties && typeof feature.properties === 'object' ? feature.properties : {}
    ) as Record<string, unknown>
    return { feature, properties, label: `feature ${i + 1}` }
  })
}

/** A field name as compared: any case, no underscores. A shapefile keeps only the first ten characters. */
const folded = (key: string) => key.toUpperCase().replace(/_/g, '')
/** The values under any of `keys`, in the order the keys are given. */
function valuesOf(properties: Record<string, unknown>, keys: readonly string[]) {
  const fields = Object.entries(properties)
  return keys.flatMap((key) =>
    fields.flatMap(([field, value]) =>
      folded(field) === folded(key) || field.toUpperCase() === key.slice(0, 10) ? [value] : [],
    ),
  )
}
function wordOf(properties: Record<string, unknown>, keys: readonly string[]) {
  for (const value of valuesOf(properties, keys)) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
}

// A block's own number comes before a file's row number, which GIS software writes as ID.
const NAMES = ['NAME', 'BLOCK_NAME', 'BLOCK', 'BLOCK_ID', 'CUTBLOCK_ID', 'CUT_BLOCK_ID', 'OPENING_ID', 'ID']
const nameOf = (properties: Record<string, unknown>, fallback: string) => wordOf(properties, NAMES) ?? fallback

const yearOf = (properties: Record<string, unknown>) => {
  for (const found of valuesOf(properties, ['YEAR', 'HARVEST_YEAR', 'CUT_YEAR', 'DISTURBANCE_YEAR'])) {
    const value = Number(found)
    if (Number.isInteger(value) && value >= YEAR_RANGE[0] && value <= YEAR_RANGE[1]) return value
  }
  return null
}

/** Fields only a timber sale has. A licence number alone may be a forest licence. */
const SALE_NAMES = ['TIMBER_SALE', 'TIMBER_SALE_LICENCE', 'TSL', 'TSL_ID', 'TSL_NUMBER']
const LICENCES = ['LICENCE', 'LICENCE_ID', 'LICENCE_NUMBER', 'LICENSE', 'LICENSE_ID', 'FOREST_FILE_ID']
function offerOf(properties: Record<string, unknown>): Offer | undefined {
  const fiscal = Number(valuesOf(properties, ['AUCTION_FISCAL', 'OFFER_FY'])[0])
  const quarter = wordOf(properties, ['AUCTION_QUARTER', 'OFFER_QTR'])
  return Number.isInteger(fiscal) && fiscal >= 1900 && fiscal <= 2300 && QUARTERS.includes(quarter as Quarter)
    ? { fiscal, quarter: quarter as Quarter }
    : undefined
}

/**
 * Adds each polygon as a block. A feature's `year` puts the block in the schedule under review at
 * that year; without one it starts at the first projection year, as a drawn block does.
 *
 * A licence number is kept on the block. The blocks are grouped into timber sales by it when the file
 * says they are sales, or `sales` says this person plans sales: a forest licence's blocks carry a
 * number too, and they are not a sale.
 */
export function importBlocks(plan: Plan, data: unknown, fileName: string, sales = false) {
  let next = plan
  const added: string[] = []
  const inSales: string[] = []
  let assumed = 0
  const offers = new Map<string, Offer>()
  for (const { feature, properties, label } of featuresOf(data)) {
    const geometry = parseShape(feature.geometry, `${fileName} ${label}`)
    const made = addBlock(next, nameOf(properties, `${fileName} #${added.length + 1}`), geometry)
    const saleName = wordOf(properties, SALE_NAMES)
    const licence = (saleName ?? wordOf(properties, LICENCES))?.slice(0, 200)
    const offer = offerOf(properties)
    next = {
      ...made.plan,
      blocks: made.plan.blocks.map((b) =>
        b.id === made.id ? { ...b, source: fileName, ...(licence ? { licence } : {}) } : b,
      ),
    }
    if (licence && offer && !offers.has(licence)) offers.set(licence, offer)
    if (licence && (sales || saleName || offer)) inSales.push(made.id)
    const year = yearOf(properties)
    if (year !== null) next = setEntry(next, next.reviewSchedule, made.id, { year })
    else assumed++
    added.push(made.id)
  }
  if (inSales.length) next = groupByLicence(next, inSales, offers)
  return { plan: next, added, assumed }
}

/** What an import did with the licence numbers in its file, in a sentence, or nothing. */
export function importedSales(plan: Plan, added: readonly string[]) {
  const blocks = plan.blocks.filter((b) => added.includes(b.id) && b.licence)
  const grouped = [...new Set(blocks.flatMap((b) => plan.sales?.find((s) => s.id === b.sale)?.name ?? []))]
  const kept = [...new Set(blocks.flatMap((b) => (b.sale ? [] : [b.licence!])))]
  const named = (all: string[]) => all.slice(0, 3).join(', ') + (all.length > 3 ? ` and ${all.length - 3} more` : '')
  return [
    grouped.length && `Grouped into timber ${grouped.length === 1 ? 'sale' : 'sales'} ${named(grouped)}.`,
    kept.length && `Kept licence ${kept.length === 1 ? 'number' : 'numbers'} ${named(kept)}.`,
  ]
    .filter(Boolean)
    .join(' ')
}

/** Adds each polygon to the baseline. `assumedYear` stands in where the file gives no year. */
export function importBaseline(plan: Plan, data: unknown, fileName: string, assumedYear: number) {
  let next = plan
  let assumed = 0
  const features = featuresOf(data)
  for (const { feature, properties, label } of features) {
    const year = yearOf(properties)
    if (year === null) assumed++
    const rawKind = String(properties.kind ?? properties.KIND ?? '').toLowerCase()
    const kind: DisturbanceKind = (disturbanceKinds as readonly string[]).includes(rawKind)
      ? (rawKind as DisturbanceKind)
      : 'unspecified'
    next = addDisturbance(next, {
      name: nameOf(properties, `${fileName} #${next.baseline.length + 1}`),
      kind,
      year: year ?? assumedYear,
      yearBasis: year === null ? 'editor-default' : 'source-attribute',
      source: fileName,
      geometry: parseShape(feature.geometry, `${fileName} ${label}`),
    }).plan
  }
  return { plan: next, added: features.length, assumed }
}

/**
 * A reporting unit's boundary from a GeoJSON file: every polygon in it, as one shape. Lines and
 * points are refused rather than skipped, because a boundary that lost a part would clip wrongly.
 */
export function importUnit(data: unknown, fileName: string): { source: string; geometry: Shape } {
  const polygons: Position[][][] = []
  for (const { feature, label } of featuresOf(data)) {
    const shape = parseShape(feature.geometry, `${fileName} ${label}`)
    if (shape.type === 'Polygon') polygons.push(shape.coordinates)
    else polygons.push(...shape.coordinates)
  }
  const geometry: Shape =
    polygons.length === 1
      ? { type: 'Polygon', coordinates: polygons[0] }
      : { type: 'MultiPolygon', coordinates: polygons }
  return { source: fileName, geometry }
}

/**
 * Spatial retention or recruitment areas that section D.1 counts whole toward Objectives A and B.
 * Each feature keeps its name and its approval reference (`reference`, `REFERENCE` or `approval`);
 * one without a reference is still read, and the panel shows it as unreferenced.
 */
export function importRetentionAreas(
  existing: { id: string }[],
  data: unknown,
  fileName: string,
): { id: string; name: string; reference: string; geometry: Shape }[] {
  const taken = new Set(existing.map((r) => r.id))
  return featuresOf(data).map(({ feature, properties, label }, i) => {
    let n = existing.length + i + 1
    while (taken.has(`retention-${n}`)) n++
    const id = `retention-${n}`
    taken.add(id)
    const reference = ['reference', 'REFERENCE', 'approval', 'APPROVAL']
      .map((k) => properties[k])
      .find((v): v is string => typeof v === 'string' && v.trim() !== '')
    return {
      id,
      name: nameOf(properties, `${fileName} ${label}`),
      reference: reference?.trim() ?? '',
      geometry: parseShape(feature.geometry, `${fileName} ${label}`),
    }
  })
}
