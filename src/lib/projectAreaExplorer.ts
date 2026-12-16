/**
 * The `area-explorer-v1` project workspace: polygons a person looks through rather than reads in order.
 * Each level is one polygon layer (operating areas, the business areas holding them), coloured by a
 * class field, searched, filtered, listed, opened in the shared table and focused by a click. The
 * contract is `docs/project-area-explorer.md`.
 *
 * Parsed by hand (no schema library ships to the browser). No DOM and no network.
 */

import { isArcgisQueryUrl, QUERY_PARTS_LIMITS } from './arcgisQueryParts'

export interface AreaExplorerClassDef {
  value: string
  label: string
  color: string
}

/**
 * A hatch over the areas a colouring's one colour cannot tell apart, such as ones partly available and
 * partly flown with nothing listed. It marks the whole area, not the ground inside it.
 */
export interface AreaExplorerHatchDef {
  label: string
  color: string
  /** An area is hatched when every one of these number fields is at least its `min`. */
  where: Array<{ property: string; min: number }>
  /** A field shown beside `label` on a hatched area's hover card. */
  value?: { property: string; format: AreaExplorerFormat }
}

/** What a focused area is coloured by: its listed tiles' year, its newest flight's year, or the tiles' stated density. */
export type AreaExplorerFocusView = 'tiles' | 'flights' | 'density'

const FOCUS_VIEWS: readonly AreaExplorerFocusView[] = ['tiles', 'flights', 'density']

/** One way to colour a level: a field whose values are classes. */
export interface AreaExplorerColourDef {
  id: string
  label: string
  property: string
  classes: AreaExplorerClassDef[]
  /** For a value no class names. */
  otherColor: string
  hatch?: AreaExplorerHatchDef
  /** The view a focused area opens in under this colouring (default `tiles`). */
  focusView?: AreaExplorerFocusView
}

export type AreaExplorerFormat = 'text' | 'number' | 'percent' | 'hectares' | 'year' | 'years'

/** A field shown in the table and on the card. */
export interface AreaExplorerFieldDef {
  property: string
  label: string
  format: AreaExplorerFormat
  /** Shown in the table (default true). */
  table: boolean
  /** Shown on the focused area's card (default true). */
  card: boolean
  /** For a percentage: the property holding its hectares, printed beside it on the card. */
  amount?: string
  /** For a count: the property holding what it is counted from, so the card reads "24 of 29". */
  of?: string
}

export type AreaExplorerSummaryDef =
  | { metric: 'count'; label: string }
  | { metric: 'sum'; label: string; property: string; format: AreaExplorerFormat }
  /** Σ numerator ÷ Σ denominator over the areas shown, as a percentage. */
  | { metric: 'ratio'; label: string; numerator: string; denominator: string }

/** A dropdown of a field's distinct values. */
export interface AreaExplorerFilterDef {
  property: string
  label: string
  allLabel: string
}

/** An array field of objects shown on the card, one row each, optionally linked. */
export interface AreaExplorerListDef {
  property: string
  label: string
  /** `{key}` is the item's own value, then the area's. */
  text: string
  href?: string
  hrefLabel?: string
}

/** `{key}` in `href` is filled from the area's properties, each value URL-encoded. */
export interface AreaExplorerLinkDef {
  label: string
  href: string
}

/** A click on an area of this level can open another level filtered to it. */
export interface AreaExplorerDrillDef {
  level: string
  /** Property of the target level compared with `value`. */
  property: string
  /** Property of this level's area. */
  value: string
  /** `{name}` is the area's name, `{count}` how many it opens. */
  label: string
}

/** Drawn over the focused area only. */
export interface AreaExplorerFocusDef {
  type: 'lidarbc-tiles'
  product: 'pointcloud'
  /** What ground no tile lists is called. */
  gapLabel: string
  /**
   * Splits that ground by LidarBC's acquisition footprints: `label` for what was flown, `unflownLabel`
   * for the rest. Without it all of it is drawn as one.
   */
  flown?: { label: string; unflownLabel: string }
  /**
   * The focused area's full outline, read when it is focused (`{key}` filled from its row, encoded):
   * a display layer is simplified, and the tiles and the gap are read against the area itself.
   * Without it they are read against the drawn outline.
   */
  outline?: string
}

export interface AreaExplorerAttributesDef {
  data: string
  boundaryProperty: string
  attributeProperty: string
  recordsProperty?: string
}

export interface AreaExplorerLevelDef {
  id: string
  label: string
  singular: string
  plural: string
  /** A polygon FeatureCollection: a `/data/` path or an HTTPS URL. */
  data: string
  /**
   * An ArcGIS `/query` address read as this many smaller queries at once (2–12), because the
   * service's time before its first byte grows with the shapes asked for (`readQueryInParts`).
   */
  parts?: number
  /** Records joined onto the polygons, as the story's layers join them. */
  attributes?: AreaExplorerAttributesDef
  idProperty: string
  nameProperty: string
  colourBy: AreaExplorerColourDef[]
  fields: AreaExplorerFieldDef[]
  summary: AreaExplorerSummaryDef[]
  search: { placeholder: string; properties: string[] }
  filters: AreaExplorerFilterDef[]
  sort: { property: string; direction: 'asc' | 'desc' }
  lists: AreaExplorerListDef[]
  links: AreaExplorerLinkDef[]
  drill?: AreaExplorerDrillDef
  focus?: AreaExplorerFocusDef
  /** A note under the level's figures: what they measure. */
  note?: string
}

export interface ProjectAreaExplorerWorkspaceDef {
  type: 'area-explorer'
  schema: 'area-explorer-v1'
  map: { center: [number, number]; zoom: number; minZoom: number; maxZoom: number }
  labels: { loading: string; unavailable: string }
  levels: AreaExplorerLevelDef[]
}

const FORMATS: readonly AreaExplorerFormat[] = ['text', 'number', 'percent', 'hectares', 'year', 'years']

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

function isHttps(value: string) {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

/** A `/data/…` path on this site or an HTTPS URL. */
export function isAreaDataUrl(value: unknown): value is string {
  return typeof value === 'string' && ((value.startsWith('/') && !value.startsWith('//')) || isHttps(value))
}

/** A link is a path on this site or an HTTPS URL, once its `{keys}` are filled. */
function isLinkTemplate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const filled = value.replace(/\{[^}]+\}/g, '0')
  return (filled.startsWith('/') && !filled.startsWith('//')) || isHttps(filled)
}

function list<T>(value: unknown, read: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(read).filter((item): item is T => item !== null) : []
}

function format(value: unknown): AreaExplorerFormat {
  return FORMATS.includes(value as AreaExplorerFormat) ? (value as AreaExplorerFormat) : 'text'
}

/** A hatch with any condition it cannot read is dropped whole: fewer conditions would hatch more areas. */
function hatch(value: unknown): AreaExplorerHatchDef | null {
  if (!isObject(value) || !text(value.label) || !isColor(value.color) || !Array.isArray(value.where)) return null
  const where = list(value.where, (item) =>
    isObject(item) && text(item.property) && finite(item.min) ? { property: item.property, min: item.min } : null,
  )
  if (!where.length || where.length !== value.where.length) return null
  const shown = value.value
  return {
    label: value.label,
    color: value.color,
    where,
    ...(isObject(shown) &&
      text(shown.property) && { value: { property: shown.property, format: format(shown.format) } }),
  }
}

function colour(value: unknown): AreaExplorerColourDef | null {
  if (!isObject(value) || !text(value.id) || !text(value.label) || !text(value.property)) return null
  const classes = list(value.classes, (item) =>
    isObject(item) && typeof item.value === 'string' && text(item.label) && isColor(item.color)
      ? { value: item.value, label: item.label, color: item.color }
      : null,
  )
  if (!classes.length) return null
  const hatched = hatch(value.hatch)
  return {
    id: value.id,
    label: value.label,
    property: value.property,
    classes,
    otherColor: isColor(value.otherColor) ? value.otherColor : '#94a3b8',
    ...(hatched && { hatch: hatched }),
    ...(FOCUS_VIEWS.includes(value.focusView as AreaExplorerFocusView) && {
      focusView: value.focusView as AreaExplorerFocusView,
    }),
  }
}

function field(value: unknown): AreaExplorerFieldDef | null {
  if (!isObject(value) || !text(value.property) || !text(value.label)) return null
  return {
    property: value.property,
    label: value.label,
    format: format(value.format),
    table: value.table !== false,
    card: value.card !== false,
    ...(value.format === 'percent' && text(value.amount) && { amount: value.amount }),
    ...(value.format === 'number' && text(value.of) && { of: value.of }),
  }
}

function summary(value: unknown): AreaExplorerSummaryDef | null {
  if (!isObject(value) || !text(value.label)) return null
  if (value.metric === 'count') return { metric: 'count', label: value.label }
  if (value.metric === 'sum' && text(value.property))
    return { metric: 'sum', label: value.label, property: value.property, format: format(value.format) }
  if (value.metric === 'ratio' && text(value.numerator) && text(value.denominator))
    return { metric: 'ratio', label: value.label, numerator: value.numerator, denominator: value.denominator }
  return null
}

function level(value: unknown): AreaExplorerLevelDef | null {
  if (!isObject(value)) return null
  const { id, label, data, idProperty, nameProperty } = value
  if (!text(id) || !text(label) || !isAreaDataUrl(data) || !text(idProperty) || !text(nameProperty)) return null
  const colourBy = list(value.colourBy, colour)
  const fields = list(value.fields, field)
  if (!colourBy.length || !fields.length) return null
  const attributes = value.attributes
  const join =
    isObject(attributes) &&
    isAreaDataUrl(attributes.data) &&
    text(attributes.boundaryProperty) &&
    text(attributes.attributeProperty)
      ? {
          data: attributes.data,
          boundaryProperty: attributes.boundaryProperty,
          attributeProperty: attributes.attributeProperty,
          ...(text(attributes.recordsProperty) && { recordsProperty: attributes.recordsProperty }),
        }
      : undefined
  const search = isObject(value.search) ? value.search : {}
  const sort = isObject(value.sort) ? value.sort : {}
  const drill = value.drill
  const focus = value.focus
  return {
    id,
    label,
    singular: text(value.singular) ? value.singular : 'area',
    plural: text(value.plural) ? value.plural : 'areas',
    data,
    ...(typeof value.parts === 'number' &&
      Number.isInteger(value.parts) &&
      value.parts >= QUERY_PARTS_LIMITS.min &&
      value.parts <= QUERY_PARTS_LIMITS.max &&
      isArcgisQueryUrl(data) && { parts: value.parts }),
    ...(join && { attributes: join }),
    idProperty,
    nameProperty,
    colourBy,
    fields,
    summary: list(value.summary, summary),
    search: {
      placeholder: text(search.placeholder) ? search.placeholder : 'Search…',
      properties: list(search.properties, (item) => (text(item) ? item : null)),
    },
    filters: list(value.filters, (item) =>
      isObject(item) && text(item.property) && text(item.label)
        ? { property: item.property, label: item.label, allLabel: text(item.allLabel) ? item.allLabel : 'All' }
        : null,
    ),
    sort: {
      property: text(sort.property) ? sort.property : nameProperty,
      direction: sort.direction === 'desc' ? 'desc' : 'asc',
    },
    lists: list(value.lists, (item) =>
      isObject(item) && text(item.property) && text(item.label) && text(item.text)
        ? {
            property: item.property,
            label: item.label,
            text: item.text,
            ...(isLinkTemplate(item.href) && { href: item.href }),
            ...(text(item.hrefLabel) && { hrefLabel: item.hrefLabel }),
          }
        : null,
    ),
    links: list(value.links, (item) =>
      isObject(item) && text(item.label) && isLinkTemplate(item.href) ? { label: item.label, href: item.href } : null,
    ),
    ...(isObject(drill) &&
      text(drill.level) &&
      text(drill.property) &&
      text(drill.value) &&
      text(drill.label) && {
        drill: { level: drill.level, property: drill.property, value: drill.value, label: drill.label },
      }),
    ...(isObject(focus) &&
      focus.type === 'lidarbc-tiles' && {
        focus: {
          type: 'lidarbc-tiles' as const,
          product: 'pointcloud' as const,
          gapLabel: text(focus.gapLabel) ? focus.gapLabel : 'No tile listed',
          ...(isObject(focus.flown) &&
            text(focus.flown.label) &&
            text(focus.flown.unflownLabel) && {
              flown: { label: focus.flown.label, unflownLabel: focus.flown.unflownLabel },
            }),
          ...(isLinkTemplate(focus.outline) && { outline: focus.outline }),
        },
      }),
    ...(text(value.note) && { note: value.note }),
  }
}

/** The workspace, or `undefined` when it is not a usable `area-explorer-v1`. */
export function normalizeAreaExplorerWorkspace(value: Json): ProjectAreaExplorerWorkspaceDef | undefined {
  if (value.type !== 'area-explorer' || value.schema !== 'area-explorer-v1') return undefined
  const map = isObject(value.map) ? value.map : {}
  const center = map.center
  if (!Array.isArray(center) || center.length !== 2 || !finite(center[0]) || !finite(center[1]) || !finite(map.zoom))
    return undefined
  const levels = list(value.levels, level)
  const ids = new Set(levels.map((l) => l.id))
  if (!levels.length || ids.size !== levels.length) return undefined
  // A drill to a level the package does not hold is dropped rather than left to fail on a click.
  for (const l of levels) if (l.drill && !ids.has(l.drill.level)) delete l.drill
  const labels = isObject(value.labels) ? value.labels : {}
  return {
    type: 'area-explorer',
    schema: 'area-explorer-v1',
    map: {
      center: [center[0], center[1]],
      zoom: map.zoom,
      minZoom: finite(map.minZoom) ? map.minZoom : 3,
      maxZoom: finite(map.maxZoom) ? map.maxZoom : 15,
    },
    labels: {
      loading: text(labels.loading) ? labels.loading : 'Loading areas…',
      unavailable: text(labels.unavailable) ? labels.unavailable : 'The areas could not be read',
    },
    levels,
  }
}
