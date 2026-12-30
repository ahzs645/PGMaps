/**
 * Reads a layer gallery file and says what is wrong with it, field by field. Field lists are checked
 * against the names that must never be requested (holders, clients, owners, people). DOM and network free.
 */
import { WMS_MAX_RETRIES } from './wmsRetry'
import { int, list, object, oneOf, optional, strictObject, text, distinct } from '@/lib/jsonGuards'
import {
  CATEGORICAL_PALETTE_IDS,
  GALLERY_THEMES,
  type BlocksAccess,
  type GalleryAccess,
  type GalleryLayer,
  type GalleryPreview,
  type GalleryStyle,
  type IdentifyField,
  type SnapshotAccess,
  type TilesAccess,
  type WmsAccess,
} from './types'

/**
 * Attribute names the gallery never asks for or keeps: a holder's, client's, owner's, operator's,
 * permittee's, applicant's, consultant's or crew's name, an address or phone, a person who edited a record, and the free-text road
 * and stream names PSCIS and forest tenures carry. A public map name (`ROAD_NAME_FULL` of the Digital
 * Road Atlas) and a region's name are allowed by name.
 */
const BLOCKED_FIELD =
  /CLIENT|HOLDER|PERMITTEE|APPLICANT|OWNER_NAME|LICENCEE|LICENSEE|ADDRESS|OPERATOR|CONSULTANT|CREW|PERSON|COMPANY|PROPONENT|USERID|WHO_|POSTAL|PHONE|RESPONSIBLE_PARTY|ROAD_NAME|STREAM_NAME|ROAD_SECTION_NAME|GIS_CHANGE_PERSON|^OWNER$/
const ALLOWED_FIELDS = new Set(['ROAD_NAME_FULL', 'REGION_RESPONSIBLE_NAME'])

/** Whether an attribute may be read for identify. */
export const identifyFieldAllowed = (field: string) => ALLOWED_FIELDS.has(field) || !BLOCKED_FIELD.test(field)

const httpsUrl = (value: unknown, label: string) => {
  const url = text(value, label, 400)
  if (!/^https:\/\/\S+$/.test(url)) throw Error(`${label} must be an https link.`)
  return url
}

function parseStyle(raw: unknown, label: string): GalleryStyle {
  const v = strictObject(raw, label, ['id', 'label'])
  if (typeof v.id !== 'string' || !/^[A-Za-z0-9_]*$/.test(v.id))
    throw Error(`${label}.id must be a style name of letters, digits and _ (empty for the service's default).`)
  return { id: v.id, label: text(v.label, `${label}.label`, 60) }
}

function parseIdentify(raw: unknown, label: string): IdentifyField {
  const v = strictObject(raw, label, ['field', 'label'])
  const field = text(v.field, `${label}.field`, 40)
  if (!/^[A-Z0-9_]+$/.test(field)) throw Error(`${label}.field must be an attribute name.`)
  if (!identifyFieldAllowed(field)) throw Error(`${label}.field ${field} names a person or holder; it is never read.`)
  return { field, label: text(v.label, `${label}.label`, 60) }
}

function parseWms(v: Record<string, unknown>): WmsAccess {
  const layer = text(v.layer, 'access.layer', 120)
  if (!/^WHSE_[A-Z_]+\.[A-Z0-9_]+$/.test(layer))
    throw Error('access.layer must be a BCGW object name (WHSE_….NAME, without pub:).')
  const styles = list(v.styles, 'access.styles', 16, 1).map((s, i) => parseStyle(s, `access.styles[${i}]`))
  distinct(
    styles.map((s) => s.id),
    'access.styles repeats a style.',
  )
  const identify = list(v.identify, 'access.identify', 12, 1).map((f, i) => parseIdentify(f, `access.identify[${i}]`))
  distinct(
    identify.map((f) => f.field),
    'access.identify repeats a field.',
  )
  const retries = v.retries === undefined ? undefined : int(v.retries, 'access.retries', 1, WMS_MAX_RETRIES)
  return {
    kind: 'wms',
    layer,
    styles,
    minZoom: int(v.minZoom, 'access.minZoom', 0, 16),
    identify,
    ...(retries ? { retries } : {}),
  }
}

function parseBlocks(v: Record<string, unknown>): BlocksAccess {
  const styles = list(v.styles, 'access.styles', 8, 1).map((raw, i) => {
    const label = `access.styles[${i}]`
    const s = strictObject(raw, label, ['id', 'label', 'manifest', 'palette'])
    const id = text(s.id, `${label}.id`, 40)
    const manifest = text(s.manifest, `${label}.manifest`, 200)
    if (!/^\/data\/[\w./-]+\/manifest\.json$/.test(manifest))
      throw Error(`${label}.manifest must be a /data/…/manifest.json path.`)
    return {
      id,
      label: text(s.label, `${label}.label`, 60),
      manifest,
      palette: oneOf(s.palette, `${label}.palette`, CATEGORICAL_PALETTE_IDS),
    }
  })
  distinct(
    styles.map((s) => s.id),
    'access.styles repeats a style.',
  )
  return { kind: 'categorical-blocks', styles, pickNote: text(v.pickNote, 'access.pickNote', 200) }
}

/** The hosts a tile layer may read: each answers a browser (CORS) and was checked from one. */
export const TILE_HOSTS = ['tileserver.thebeczone.ca'] as const

function parseTiles(v: Record<string, unknown>): TilesAccess {
  const url = httpsUrl(v.url, 'access.url')
  const host = new URL(url.replace(/[{}]/g, '')).hostname
  if (!(TILE_HOSTS as readonly string[]).includes(host))
    throw Error(`access.url reads ${host}, which is not one of the checked tile hosts (${TILE_HOSTS.join(', ')}).`)
  const choices = list(v.choices, 'access.choices', 4, 1).map((raw, i) => {
    const label = `access.choices[${i}]`
    const c = strictObject(raw, label, ['id', 'label', 'options'])
    const id = text(c.id, `${label}.id`, 20)
    if (!/^[a-z][a-z0-9]*$/.test(id)) throw Error(`${label}.id must be a lower-case word.`)
    const options = list(c.options, `${label}.options`, 32, 1).map((o, j) => {
      const option = parseStyle(o, `${label}.options[${j}]`)
      if (!/^[A-Za-z0-9_.-]+$/.test(option.id))
        throw Error(`${label}.options[${j}].id may hold only letters, digits, _, . and -.`)
      return option
    })
    distinct(
      options.map((o) => o.id),
      `${label} repeats an option.`,
    )
    return { id, label: text(c.label, `${label}.label`, 40), options }
  })
  distinct(
    choices.map((c) => c.id),
    'access.choices repeats a choice.',
  )
  const placeholders = [...url.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).sort()
  const expected = ['x', 'y', 'z', ...choices.map((c) => c.id)].sort()
  if (placeholders.join() !== expected.join())
    throw Error(
      `access.url must hold {z}, {x}, {y} and one placeholder a choice (${expected.join(', ')}), and no other.`,
    )
  const minZoom = int(v.minZoom, 'access.minZoom', 0, 16)
  const maxZoom = int(v.maxZoom, 'access.maxZoom', minZoom, 22)
  return {
    kind: 'tiles',
    url,
    choices,
    minZoom,
    maxZoom,
    tileSize: oneOf(v.tileSize, 'access.tileSize', [256, 512] as const),
    palette: oneOf(v.palette, 'access.palette', CATEGORICAL_PALETTE_IDS),
    readNote: text(v.readNote, 'access.readNote', 200),
  }
}

function parseSnapshot(raw: unknown): SnapshotAccess {
  const v = strictObject(raw, 'access', ['kind', 'geometry', 'minZoom', 'color', 'palette', 'identify', 'path', 'live'])
  const path = text(v.path, 'access.path', 160)
  if (!/^\/data\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.geojson\.gz$/.test(path)) throw Error('Invalid snapshot path.')
  const live = optional(v, 'live', (value) => text(value, 'access.live', 60))
  if (live && (!/^[a-z0-9-]+$/.test(live) || path !== '/data/bc-power/' + live + '.geojson.gz'))
    throw Error('Live source must match the power snapshot.')
  const color = text(v.color, 'access.color', 7)
  if (!/^#[a-f0-9]{6}$/i.test(color)) throw Error('Invalid snapshot colour.')
  const identify = list(v.identify, 'access.identify', 12, 1).map((f, i) => parseIdentify(f, `access.identify[${i}]`))
  distinct(
    identify.map((f) => f.field),
    'access.identify repeats a field.',
  )
  const styles = [{ id: 'snapshot', label: 'Saved snapshot' }]
  if (live) styles.push({ id: 'live', label: 'Current data via BCDataMapper' })
  return {
    kind: 'snapshot',
    path,
    live,
    styles,
    color,
    identify,
    geometry: oneOf(v.geometry, 'access.geometry', ['point', 'line', 'polygon'] as const),
    minZoom: int(v.minZoom, 'access.minZoom', 0, 16),
    palette: optional(v, 'palette', (p) => oneOf(p, 'access.palette', ['voltage'] as const)),
  }
}

function parsePreview(raw: unknown): GalleryPreview {
  const v = strictObject(raw, 'preview', ['place', 'at', 'zoom'])
  const [lon, lat] = list(v.at, 'preview.at', 2, 2)
  if (typeof lon !== 'number' || typeof lat !== 'number' || !(lon > -140 && lon < -113 && lat > 48 && lat < 61))
    throw Error('preview.at must be a longitude and latitude in British Columbia.')
  return { place: text(v.place, 'preview.place', 40), at: [lon, lat], zoom: int(v.zoom, 'preview.zoom', 3, 16) }
}

const LAYER_KEYS = [
  'id',
  'label',
  'theme',
  'detail',
  'page',
  'credit',
  'licence',
  'checked',
  'keywords',
  'opacity',
  'caution',
  'preview',
  'access',
] as const

/** A gallery file as a layer, or why it is not one. */
export function parseGalleryLayer(raw: unknown): { layer: GalleryLayer | null; problems: string[] } {
  try {
    const v = strictObject(raw, 'The file', LAYER_KEYS)
    const id = text(v.id, 'id', 60)
    if (!/^[a-z0-9-]+$/.test(id)) throw Error('id may hold only a–z, 0–9 and -.')
    const checked = text(v.checked, 'checked', 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checked)) throw Error('checked must be a date, YYYY-MM-DD.')
    const opacity = v.opacity
    if (typeof opacity !== 'number' || !(opacity > 0 && opacity <= 1))
      throw Error('opacity must be above 0 and at most 1.')
    const accessRaw = object(v.access, 'access')
    const kind = oneOf(accessRaw.kind, 'access.kind', ['wms', 'categorical-blocks', 'tiles', 'snapshot'] as const)
    const access: GalleryAccess =
      kind === 'snapshot'
        ? parseSnapshot(accessRaw)
        : kind === 'wms'
          ? parseWms(strictObject(accessRaw, 'access', ['kind', 'layer', 'styles', 'minZoom', 'identify', 'retries']))
          : kind === 'tiles'
            ? parseTiles(
                strictObject(accessRaw, 'access', [
                  'kind',
                  'url',
                  'choices',
                  'minZoom',
                  'maxZoom',
                  'tileSize',
                  'palette',
                  'readNote',
                ]),
              )
            : parseBlocks(strictObject(accessRaw, 'access', ['kind', 'styles', 'pickNote']))
    const keywords =
      optional(v, 'keywords', (k) => list(k, 'keywords', 16).map((word, i) => text(word, `keywords[${i}]`, 40))) ?? []
    return {
      layer: {
        id,
        label: text(v.label, 'label', 80),
        theme: oneOf(v.theme, 'theme', GALLERY_THEMES),
        detail: text(v.detail, 'detail', 400),
        page: httpsUrl(v.page, 'page'),
        credit: text(v.credit, 'credit', 300),
        licence: text(v.licence, 'licence', 80),
        checked,
        keywords,
        opacity,
        ...(v.caution !== undefined ? { caution: text(v.caution, 'caution', 300) } : {}),
        ...(v.preview !== undefined ? { preview: parsePreview(v.preview) } : {}),
        access,
      },
      problems: [],
    }
  } catch (error) {
    return { layer: null, problems: [error instanceof Error ? error.message : String(error)] }
  }
}
