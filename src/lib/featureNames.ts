/**
 * Names for imported features: a block's own identifier where its attributes carry one (the cut
 * block, block or opening id a BCTS, RESULTS or ArcGIS export writes), else a number within its
 * operating area, and the planning ids a block note heads with. Moved from the visual quality page's
 * `shapeImport.ts` so every page that imports blocks names them the same way.
 *
 * No DOM and no network.
 */

/** What a planning note heads a block with: block, licence, cutting permit, opening. */
export type BlockPlanningIds = {
  blockId?: string | null
  licenceId?: string | null
  permitId?: string | null
  openingId?: string | null
}

/**
 * Attribute names worth showing as a block label, most specific first. Forestry
 * exports rarely use `name`; they use the opening or cut block identifier.
 */
const NAME_KEYS = [
  'CUT_BLOCK_ID',
  'CUTBLOCK_ID',
  'BLOCK_ID',
  'BLOCK',
  'OPENING_ID',
  'HARVEST_AREA_ID',
  'LICENCE_ID',
  'FEATURE_ID',
  'NAME',
  'Name',
  'name',
  'LABEL',
  'label',
  'TITLE',
  'title',
  'ID',
  'id',
]

/** The most useful label a feature's attributes offer, falling back to its index. */
export function featureName(
  properties: Record<string, unknown> | null | undefined,
  fallbackIndex: number,
  prefix = 'Polygon',
): string {
  return ownName(properties) ?? `${prefix} ${fallbackIndex + 1}`
}

/** The label a feature's own attributes give it, if any of `NAME_KEYS` is filled. */
function ownName(properties: Record<string, unknown> | null | undefined): string | null {
  return properties ? firstAttribute(properties, NAME_KEYS) : null
}

/**
 * Attributes that say where a block lies, most specific first: what an unnamed block is numbered
 * within ("Buckhorn 3"), so a reviewer can tell blocks apart and find them. A licensee's plan often
 * fills the block id on a few blocks only, while every block carries its operating area.
 *
 * Only text that names a place is taken: never the numeric area columns ArcGIS writes beside these
 * (`Area`, `Shape_Area`), which are not on the list, nor a value with no letter in it.
 */
const GROUP_KEYS = [
  'OPERATING_AREA',
  'OPER_AREA',
  'OP_AREA',
  'AREA_NAME',
  'SUPPLY_BLOCK',
  'LANDSCAPE_UNIT',
  'LU_NAME',
  'DRAINAGE',
  'LOCATION',
]

/** dBASE keeps 10 characters of a column name, so ArcGIS writes `OPERATING_AREA` as `Operating_`. */
const DBASE_FIELD_NAME_LENGTH = 10

/**
 * The operating area (or other place grouping) a feature's attributes name, ignoring case and
 * matching the 10-character name a shapefile cuts a longer column name to.
 */
export function featureGroup(properties: Record<string, unknown> | null | undefined): string | null {
  if (!properties) return null
  const columns = Object.keys(properties)
  for (const key of GROUP_KEYS) {
    const wanted = new Set([key.toLowerCase(), key.slice(0, DBASE_FIELD_NAME_LENGTH).toLowerCase()])
    for (const column of columns) {
      if (!wanted.has(column.toLowerCase())) continue
      const value = properties[column]
      if (typeof value === 'string' && /\p{L}/u.test(value)) return value.trim()
    }
  }
  return null
}

/**
 * Names for a collection's blocks, in file order. A block's own identifier is kept exactly; an
 * unnamed block is numbered within its operating area ("Buckhorn 2" is the area's second unnamed
 * block in the file), and one with no area either keeps `${prefix} N`, N its place among the
 * collection's polygons. A made-up name never repeats another block's name: it takes the next free
 * number instead.
 */
export function blockNames(features: ReadonlyArray<Record<string, unknown>>, prefix: string): string[] {
  const own = features.map(ownName)
  const used = new Set(own.filter((name): name is string => name !== null))
  const counts = new Map<string, number>()
  return features.map((properties, index) => {
    const named = own[index]
    if (named) return named
    const group = featureGroup(properties)
    let number = group === null ? index : (counts.get(group) ?? 0)
    let name: string
    do {
      number += 1
      name = `${group ?? prefix} ${number}`
    } while (used.has(name))
    if (group !== null) counts.set(group, number)
    used.add(name)
    return name
  })
}

/**
 * An attribute by name, ignoring case: an ArcGIS export writes `Block_ID` where
 * a BCTS one writes `BLOCK_ID`, and both mean the same column.
 */
function attribute(properties: Record<string, unknown>, key: string): string | null {
  const direct = properties[key]
  const value =
    direct !== undefined
      ? direct
      : properties[Object.keys(properties).find((name) => name.toLowerCase() === key.toLowerCase()) ?? '']
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function firstAttribute(properties: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = attribute(properties, key)
    if (value) return value
  }
  return null
}

/** Block, licence, permit and opening, from the column names BCTS and RESULTS exports use. */
export function planningIds(properties: Record<string, unknown> | null | undefined): BlockPlanningIds | undefined {
  if (!properties) return undefined
  const ids: BlockPlanningIds = {
    blockId: firstAttribute(properties, ['CUT_BLOCK_ID', 'CUTBLOCK_ID', 'BLOCK_ID', 'BLOCK']),
    licenceId: firstAttribute(properties, ['LICENCE_ID', 'LICENSE_ID', 'FOREST_FILE_ID', 'LICN_LICEN']),
    permitId: firstAttribute(properties, ['PERMIT_ID', 'CUTTING_PERMIT_ID', 'CP_ID', 'CUT_PERMIT']),
    openingId: firstAttribute(properties, ['OPENING_ID', 'OPENING']),
  }
  return Object.values(ids).some(Boolean) ? ids : undefined
}
