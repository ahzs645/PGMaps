import { z } from 'zod'
import { hex, paletteSchema, preset, type Preset } from './palettes'
import tzLookup from '@photostructure/tz-lookup'
import { readPoint } from '../shell/handoff'
import { fromGeo, toGeo } from '../city/cityModel'
import type { XY } from '../city/sceneData'
import { readCentre } from './links'

export const ORIGIN: XY = [-122.746, 53.916]
export const CITY_HALL: XY = [38.1, 351.9]
export const RADIUS_LIMIT = 1200
export const MAX_ITEMS = 250
export const MAX_MATERIALS = 80
export const MAX_ASSET_BYTES = 10 * 1024 * 1024
export const MAX_PROJECT_BYTES = 50 * 1024 * 1024
const bounded = (min: number, max: number) => z.number().min(min).max(max)
const fraction = bounded(0, 1)
const turn = bounded(-360, 360)
const positive = bounded(0.01, 5000)
const dimension = bounded(-10000, 10000)
const point = z.tuple([dimension, dimension])
const name = z.string().trim().min(1).max(100)
const id = z
  .string()
  .regex(/^[a-zA-Z0-9._-]{1,90}$/)
  .refine((v) => !Object.hasOwn(Object.prototype, v) && v !== 'prototype')
const day = z.iso.date().refine((d) => d >= '1900-01-01' && d <= '2100-12-31')
const place = z.object({
  name,
  lat: bounded(-89.9, 89.9),
  lng: bounded(-180, 180),
  source: z.enum(['city', 'world', 'blank']),
  zone: z
    .string()
    .max(80)
    .refine((v) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: v })
        return true
      } catch {
        return false
      }
    }),
})
export type Site = z.infer<typeof place>

export const inCity = (site: Pick<Site, 'lng' | 'lat'>) =>
  fromGeo([site.lng, site.lat], ORIGIN).every((v) => Math.abs(v) <= 4000)
export function siteFor(name: string, lng: number, lat: number, source?: Site['source']): Site {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 89.9)
    throw Error('Enter a latitude between −89.9 and 89.9 and a longitude between −180 and 180.')
  const city = inCity({ lng, lat })
  const zone = city ? 'America/Vancouver' : tzLookup(lat, lng)
  let supported = true
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
  } catch {
    supported = false
  }
  return {
    name: name.trim().slice(0, 100) || 'Custom site',
    lng,
    lat,
    source: source ?? (city ? 'city' : 'world'),
    zone: supported ? zone : 'UTC',
  }
}

export function citySite(at: XY, name = 'Prince George'): Site {
  const [lng, lat] = toGeo(at, ORIGIN)
  return { name, lat, lng, source: 'city', zone: 'America/Vancouver' }
}

export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const seasons = [
  { label: 'March equinox', suffix: '03-20' },
  { label: 'June solstice', suffix: '06-21' },
  { label: 'September equinox', suffix: '09-22' },
  { label: 'December solstice', suffix: '12-21' },
]
export const layerNames = {
  buildings: 'Buildings',
  trees: 'Trees',
  roads: 'Roads',
  parks: 'Parks',
  water: 'Water',
  landUse: 'Land use',
  primary: 'Main roads',
  secondary: 'Secondary roads',
  local: 'Local roads',
  education: 'Education',
  health: 'Healthcare',
  civic: 'Civic and culture',
  utility: 'Utility and industry',
  mains: 'Utility mains',
  flood: 'Floodplain',
  zones: 'Zoning',
  lights: 'Street lights',
  compass: 'Compass',
  rings: 'Distance rings',
  grid: 'Grid',
  axes: 'Axes',
  contours: 'Contours',
  sun: 'Sun path',
  hours: 'Hourly marks',
  labels: 'Text labels',
  dome: 'Sky dome',
  wind: 'Wind arrows',
  objects: 'Objects',
}
export type Layer = keyof typeof layerNames
const layers = z.record(z.enum(Object.keys(layerNames) as Layer[]), z.boolean())
const clock = z.object({
  date: day,
  minute: z.int().min(0).max(1439),
  offset: bounded(-12, 14).nullable(),
  dst: z.boolean(),
})
export type Clock = z.infer<typeof clock>
const settings = z.object({
  ink: paletteSchema,
  preset: z.int().min(1).max(27),
  show: layers,
  edges: z.boolean(),
  split: z.boolean(),
  footprint: z.enum(['circle', 'square']),
  feather: fraction,
  solid: z.boolean(),
  thickness: bounded(1, 200),
  terrain: z.boolean(),
  relief: bounded(0.1, 5),
  elevation: bounded(-300, 300),
  height: bounded(0.1, 6),
  foundation: bounded(0, 80),
  opacity: fraction,
  treeHeight: bounded(0.1, 5),
  treeOpacity: fraction,
  density: fraction,
  roadWidth: bounded(0.1, 4),
  roadOpacity: fraction,
  waterOpacity: fraction,
  parkOpacity: fraction,
  basemap: z.enum(['diagram', 'streets', 'light', 'dark', 'outdoors', 'day', 'night', 'satellite', 'hybrid', 'none']),
  mapOpacity: fraction,
  tileZoom: z.int().min(0).max(19),
  contourStep: bounded(0.5, 100),
  gridStep: bounded(5, 1000),
  rings: z.int().min(1).max(12),
  ringDash: bounded(0, 20),
  shadow: fraction,
  groundShadows: z.boolean(),
  faceShadows: z.boolean(),
  quality: z.enum(['low', 'medium', 'high']),
  text: bounded(0.5, 2),
  scale: bounded(0.2, 2),
  sunScale: bounded(0.2, 1.4),
  sunSize: bounded(0.3, 4),
  line: bounded(0.2, 6),
  compassLine: bounded(0.2, 5),
  dash: bounded(0, 20),
  months: z.array(z.object({ show: z.boolean(), day: z.int().min(1).max(31), colour: hex })).length(12),
  windScale: bounded(0.25, 3),
  hud: z.boolean(),
  hudCorner: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']),
  hudScale: bounded(0.5, 2),
})
export type Style = z.infer<typeof settings>

const gust = z.object({ bearing: bounded(0, 360), speed: bounded(0, 120), enabled: z.boolean() })
const climate = z.object({
  primary: gust,
  secondary: gust,
  temperature: bounded(-100, 90).nullable(),
  humidity: bounded(0, 100).nullable(),
  asOf: bounded(-8640000000000000, 8640000000000000).nullable(),
})
export type Wind = z.infer<typeof climate>
export const uses = ['regular', 'education', 'health', 'civic', 'utility'] as const
const buildingChange = z.object({
  hidden: z.boolean().optional(),
  height: bounded(0.5, 1000).optional(),
  colour: hex.optional(),
  use: z.enum(uses).optional(),
  note: name.optional(),
})
export type BuildingChange = z.infer<typeof buildingChange>
export const kinds = [
  'pin',
  'arrow',
  'doubleArrow',
  'turn',
  'dashedArrow',
  'viewCone',
  'wind',
  'stream',
  'swirl',
  'compass',
  'rose',
  'target',
  'sun',
  'storm',
  'cloud',
  'rain',
  'ripples',
  'circle',
  'tree',
  'text',
  'box',
  'cylinder',
  'sphere',
  'pyramid',
  'cone',
  'tower',
  'truck',
  'pickup',
  'drone',
  'excavator',
  'turbine',
  'line',
  'area',
  'image',
  'model',
] as const
export type Kind = (typeof kinds)[number]
const group = z.object({ id, name, visible: z.boolean(), locked: z.boolean() })
const asset = z
  .string()
  .max(14_000_000)
  .refine(
    (v) =>
      /^data:(image\/(jpeg|png|webp)|model\/gltf-binary);base64,[a-zA-Z0-9+/]+={0,2}$/.test(v) &&
      (v.length - v.indexOf(',') - 1) % 4 === 0,
  )
const surface = z.object({
  colour: hex,
  opacity: fraction,
  mask: z.enum(['none', 'circle', 'split', 'strip', 'rectangle', 'star', 'image']),
  invert: z.boolean(),
  maskImage: id.optional(),
  texture: id.optional(),
  uv: z.enum(['default', 'stretch', 'repeat', 'fit']),
  size: bounded(0.1, 5),
  rotation: turn,
  dx: bounded(-1, 1),
  dy: bounded(-1, 1),
  blur: fraction,
  spread: bounded(-1, 1),
})
export type Surface = z.infer<typeof surface>
const material = z.object({ id, name, surface })
export type SceneMaterial = z.infer<typeof material>
const slot = z.object({ hidden: z.boolean().optional(), material: id.optional(), surface: surface.optional() })
export type MaterialSlot = z.infer<typeof slot>
const item = z.object({
  id,
  kind: z.enum(kinds),
  group: id,
  name,
  x: dimension,
  z: dimension,
  y: dimension,
  angle: turn,
  w: positive,
  h: positive,
  d: positive,
  locked: z.boolean(),
  edge: z.boolean(),
  fill: z.boolean(),
  cast: z.boolean(),
  receive: z.boolean(),
  front: z.boolean(),
  note: z.boolean(),
  caption: z.boolean().optional(),
  facing: z.boolean(),
  dash: bounded(0, 200),
  gap: bounded(0, 200),
  motion: z.enum(['still', 'wipe', 'expand', 'draw', 'spin']),
  speed: bounded(0.1, 10),
  points: z.array(point).max(5000).optional(),
  asset: id.optional(),
  ...surface.shape,
  material: id.optional(),
  parts: z.record(z.string().regex(/^part-\d{1,5}$/), slot).optional(),
})
export type Item = z.infer<typeof item>
export type Group = z.infer<typeof group>
export const poseSchema = z.object({
  target: z.tuple([dimension, dimension, dimension]),
  tilt: bounded(0, 90),
  azimuth: turn,
  zoom: bounded(0.005, 300),
  perspective: z.boolean(),
})
export type Pose = z.infer<typeof poseSchema>
const projectSchema = z.object({
  format: z.literal('pgmaps-site-v1'),
  name,
  site: place,
  clock,
  radius: bounded(25, RADIUS_LIMIT),
  north: turn,
  units: z.enum(['m', 'ft']),
  style: settings,
  wind: climate,
  changes: z.record(id, buildingChange),
  hideTrees: z.array(id).max(20000),
  materials: z.array(material).max(MAX_MATERIALS).default([]),
  items: z.array(item).max(MAX_ITEMS),
  groups: z.array(group).min(1).max(50),
  views: z.array(z.object({ name, pose: poseSchema })).max(50),
  assets: z.record(id, asset),
  background: id.optional(),
  title: z.string().max(200).optional(),
  camera: poseSchema.optional(),
  hiddenOrder: z.array(id).max(36000).default([]),
})
export type Project = z.infer<typeof projectSchema>
export const sectionNames = {
  context: 'Site and context',
  sun: 'Sun diagram',
  symbols: 'Symbols',
  display: 'Workspace and shadows',
  notes: 'Notes',
  wind: 'Wind arrows',
}
export type StyleSection = keyof typeof sectionNames
export const sectionKeys = Object.keys(sectionNames) as StyleSection[]
export const savedStyle = z.object({
  format: z.literal('pgmaps-style-v1'),
  name,
  style: settings,
  units: projectSchema.shape.units.optional(),
  sections: z.array(z.enum(sectionKeys)).min(1).max(sectionKeys.length).optional(),
})
export type SavedStyle = z.infer<typeof savedStyle>
export const styleBook = z.array(savedStyle).max(80)
export function parseProject(data: unknown) {
  const checked = projectSchema.safeParse(data)
  if (!checked.success)
    throw Error(
      'Choose a valid PGMaps site diagram project. Check ' +
        (checked.error.issues[0].path.join('.') || 'the file format') +
        '.',
    )
  const p = checked.data
  if (p.site.source === 'city' && !inCity(p.site))
    throw Error(
      'This location lies outside the Prince George sheet. Choose a project with OpenStreetMap or a blank site.',
    )
  const groups = new Set(p.groups.map((g) => g.id))
  const materials = new Set(p.materials.map((m) => m.id))
  const wrongImage = (key?: string) => key !== undefined && !p.assets[key]?.startsWith('data:image/')
  const missing = (key?: string) => key !== undefined && !materials.has(key)
  const invalid = (s: Surface) => wrongImage(s.texture) || wrongImage(s.maskImage)
  const broken = (i: Item) =>
    !groups.has(i.group) ||
    missing(i.material) ||
    invalid(i) ||
    (i.kind === 'model' || i.kind === 'image') !== !!i.asset ||
    (i.asset && !p.assets[i.asset]?.startsWith(i.kind === 'model' ? 'data:model/' : 'data:image/')) ||
    (i.parts &&
      (i.kind !== 'model' ||
        Object.values(i.parts).some((v) => missing(v.material) || (v.surface && invalid(v.surface))))) ||
    (i.kind === 'line' || i.kind === 'area' ? !i.points || i.points.length < (i.kind === 'line' ? 2 : 3) : !!i.points)
  const files = Object.values(p.assets)
  if (files.length > 400 || files.reduce((size, url) => size + url.length, 0) > MAX_PROJECT_BYTES)
    throw Error('The project contains too much embedded media.')
  if (
    groups.size !== p.groups.length ||
    new Set(p.items.map((i) => i.id)).size !== p.items.length ||
    materials.size !== p.materials.length ||
    p.materials.some((m) => invalid(m.surface)) ||
    wrongImage(p.background) ||
    p.items.some(broken)
  ) {
    throw Error('The project contains duplicate IDs, an incomplete drawing or a missing material or file.')
  }
  return p
}

export function applyPreset(style: Style, p: Preset): Style {
  return {
    ...style,
    preset: p.id,
    ink: { ...p.ink },
    edges: p.edges,
    split: p.hierarchy,
    opacity: p.buildings,
    treeOpacity: p.trees,
    shadow: p.shadow,
    show: { ...style.show, landUse: p.landUse },
    basemap: 'diagram',
    mapOpacity: 1,
  }
}
export function basicStyle(light: boolean): Style {
  const look = preset(light ? 7 : 1)
  const off: Layer[] = ['grid', 'contours', 'axes', 'landUse', 'mains', 'flood', 'zones', 'lights']
  return {
    preset: look.id,
    ink: { ...look.ink },
    show: Object.fromEntries(Object.keys(layerNames).map((k) => [k, !off.includes(k as Layer)])) as Style['show'],
    edges: true,
    split: true,
    footprint: 'circle',
    feather: 0.09,
    solid: true,
    thickness: 14,
    terrain: false,
    relief: 1,
    elevation: 0,
    height: 1,
    foundation: 2,
    opacity: look.buildings,
    treeHeight: 1,
    treeOpacity: look.trees,
    density: 1,
    roadWidth: 1,
    roadOpacity: 1,
    waterOpacity: 1,
    parkOpacity: 1,
    basemap: 'diagram',
    mapOpacity: 1,
    tileZoom: 0,
    contourStep: 5,
    gridStep: 50,
    rings: 4,
    ringDash: 3,
    shadow: look.shadow,
    groundShadows: true,
    faceShadows: true,
    quality: 'medium',
    text: 1,
    scale: 1,
    sunScale: 0.86,
    sunSize: 1,
    line: 1.7,
    compassLine: 1,
    dash: 0,
    months: [
      '#7599cd',
      '#9c88bc',
      '#77999f',
      '#bf8c7f',
      '#d59e41',
      '#ee8d31',
      '#d65948',
      '#b78781',
      '#e6ae64',
      '#ac8cb7',
      '#6d8cc1',
      '#527caa',
    ].map((colour, i) => ({ colour, show: i === 11 || i === 2, day: 21 })),
    windScale: 1,
    hud: true,
    hudCorner: 'bottom-left',
    hudScale: 1,
  }
}
export const defaultWind = (): Wind => ({
  primary: { bearing: 235, speed: 3.6, enabled: true },
  secondary: { bearing: 110, speed: 1.8, enabled: false },
  temperature: null,
  humidity: null,
  asOf: null,
})
export function newProject(light: boolean, params = new URLSearchParams()): Project {
  const centre = readCentre(params)
  const point = readPoint(params)
  const site = point
    ? siteFor(params.get('name') ?? 'Custom site', ...point)
    : centre
      ? citySite(centre, params.get('name')?.trim().slice(0, 100) || 'Prince George')
      : citySite(CITY_HALL, 'City Hall')
  const blank = params.get('blank') === '1' || Math.abs(site.lat) >= 85
  const validDay = day.safeParse(params.get('day'))
  const minute = Number(params.get('minute') ?? '840')
  const radius = Number(params.get('radius') ?? '400')
  const style = basicStyle(light)
  if (point && !blank && params.get('terrain') === '1') style.terrain = true
  if (blank) {
    site.source = 'blank'
    style.show.wind = false
    style.solid = false
    style.basemap = 'none'
  }
  return {
    format: 'pgmaps-site-v1',
    name: site.name,
    site,
    clock: {
      date: validDay.success ? validDay.data : '2026-06-21',
      minute: Number.isInteger(minute) && minute >= 0 && minute < 1440 ? minute : 840,
      offset: null,
      dst: false,
    },
    radius: radius >= 25 && radius <= RADIUS_LIMIT ? radius : 400,
    north: 0,
    units: 'm',
    style,
    wind: defaultWind(),
    changes: {},
    hideTrees: [],
    hiddenOrder: [],
    materials: [],
    items: [],
    groups: [{ id: 'default', name: 'Layer 1', visible: true, locked: false }],
    views: [],
    assets: {},
  }
}
export const inUnits = (metres: number, unit: Project['units']) => (unit === 'm' ? metres : metres / 0.3048)
export const fromUnits = (value: number, unit: Project['units']) => (unit === 'm' ? value : value * 0.3048)
export const distanceText = (m: number, unit: Project['units']) => `${Number(inUnits(m, unit).toFixed(1))} ${unit}`
