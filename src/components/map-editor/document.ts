import { z } from 'zod'
import { PG_CENTER } from '@/components/ui/map-styles'
import { Brushes, Fonts, MarkerTypes, Materials, Patterns } from './catalog'

export const areaTypes = {
  circle: 'Circle',
  square: 'Square',
  polygon: 'Polygon',
  ellipse: 'Ellipse',
  rectangle: 'Rectangle',
  'polygon-hole': 'Polygon with hole',
}
export const pathTypes = {
  line: 'Line',
  curve: 'Curve',
  dashedLine: 'Dashed line',
  dashedCurve: 'Dashed curve',
  arrow: 'Arrow',
  curveArrow: 'Curved arrow',
  dashedArrow: 'Dashed arrow',
  dashedCurveArrow: 'Dashed curve arrow',
}
export const markersList = Object.values(MarkerTypes).flat()
export const featureNames: Record<string, string> = {
  ...Object.fromEntries(markersList),
  badge: 'Badge',
  ...areaTypes,
  ...pathTypes,
}
export const id = () => crypto.randomUUID?.() ?? 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2)
export const coords = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
export type LngLat = z.infer<typeof coords>
const keys = <K extends string>(o: Record<K, string>) => z.enum(Object.keys(o) as K[])
const color = z.string().regex(/^#[\da-f]{6}([\da-f]{2})?$/i)
const uid = z.string().regex(/^[\w-]{1,120}$/)
const title = z.string().max(500)
const body = z.string().max(500000)
const url = z
  .string()
  .max(8000)
  .refine((v) => !v || /^https?:\/\/[^\s]+$/i.test(v))
const image = z
  .string()
  .refine(
    (v) =>
      url.safeParse(v).success ||
      /^asset:[\w-]+$/.test(v) ||
      /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(v),
  )
const library = (o: Record<string, string[]>) => z.enum(['', ...Object.values(o).flat()])
const number = (min: number, max: number) => z.number().min(min).max(max)
const pct = number(0, 100)
const fields = {
  id: uid,
  label: title.default(''),
  note: body.default(''),
  styleId: uid.optional(),
  pinned: z.boolean().default(false),
}
export const markerStyle = z.object({
  type: z.enum([...markersList.map((m) => m[0]), 'badge' as const]).default('location_fill'),
  size: number(12, 120).default(44),
  color1: color.default('#2563eb'),
  color2: color.default('#f8fafc'),
  border: color.default('#ffffff'),
  labelColor: color.default('#182835'),
  finish: z.enum(['Flat', 'Sticker', 'Stamp']).default('Flat'),
  iconDescription: z
    .string()
    .regex(/^[\w-]+:[\w-]+$/)
    .default('mdi:map-marker'),
  imageUrl: image.default(''),
  zoom: number(1, 5).default(1),
  x: pct.default(50),
  y: pct.default(50),
})
export const pathStyle = z.object({
  type: keys(pathTypes).default('line'),
  width: number(1, 24).default(3),
  fillColors: z.array(color).min(1).max(8).default(['#e86923']),
  line: z.enum(['Flat', 'Cased', 'Glow']).default('Flat'),
  casing: color.default('#ffffff'),
  brush: library(Brushes).default('Clean'),
  force: number(0.5, 2).default(1),
})
export const texture = z.object({
  pattern: library(Patterns).default(''),
  material: library(Materials).default(''),
  tint: color.default('#172e40'),
  auto: z.boolean().default(true),
  intensity: pct.default(40),
  scale: number(4, 96).default(22),
  thickness: number(0.25, 6).default(1),
})
export const areaStyle = texture.extend({
  type: keys(areaTypes).default('polygon'),
  fill: color.default('#0f9983'),
  opacity: pct.default(44),
  stroke: color.default('#0b695b'),
  width: number(0, 12).default(2),
  radius: number(0, 1).default(0),
})
const marker = markerStyle.extend({ ...fields, lngLat: coords })
const path = pathStyle.extend({ ...fields, points: z.array(coords).min(2).max(50000) })
const area = areaStyle
  .extend({
    ...fields,
    points: z.array(coords).min(2).max(50000),
    holes: z.array(z.array(coords).min(3)).default([]),
    height: number(0, 10000).default(0),
  })
  .refine((a) =>
    a.type.startsWith('polygon')
      ? a.points.length >= 3 && (a.type !== 'polygon-hole' || a.holes.length > 0)
      : a.points.length === 2,
  )
const preset = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('markers'), id: uid, name: title, style: markerStyle }),
  z.object({ kind: z.literal('paths'), id: uid, name: title, style: pathStyle }),
  z.object({ kind: z.literal('areas'), id: uid, name: title, style: areaStyle }),
])
const article = z.object({
  id: uid,
  title: title.default(''),
  body: body.default(''),
  image: image.default(''),
  embed: url.default(''),
  links: z.array(uid).default([]),
  derive: z.boolean().default(false),
})
const asset = z.object({ id: uid, name: title, url: image })
const layerStyle = z.object({
  visible: z.boolean().optional(),
  color: color.optional(),
  outline: color.optional(),
  width: number(0, 24).optional(),
  brush: library(Brushes).optional(),
  surface: texture.optional(),
})
export const themeSchema = z.object({
  preset: title.default(''),
  primaryColor: color.default('#2563eb'),
  backgroundColor: color.default('#f8fafc'),
  waterColor: color.default('#bae6fd'),
  landcoverColor: color.default('#dcfce7'),
  roadColor: color.default('#ffffff'),
  buildingColor: color.default('#e2e8f0'),
  countryBoundaryColor: color.default('#94a3b8'),
  otherBoundaryColor: color.default('#94a3b8'),
  labelColor: color.default('#334155'),
  labelHaloColor: color.default('#f8fafc'),
  markerSize: number(28, 120).default(48),
  markerShape: z.enum(['circle_fill', 'pin', 'badge']).default('circle_fill'),
  markerFill: color.default('#2563eb'),
  markerInset: color.default('#f8fafc'),
  articleBackground: color.default('#ffffff'),
  textDefault: color.default('#475569'),
  textPrimary: color.default('#152d39'),
  textSecondary: color.default('#64748b'),
  showLabels: z.boolean().default(true),
  showWater: z.boolean().default(true),
  showLandcover: z.boolean().default(true),
  showCountryBoundaries: z.boolean().default(true),
  showOtherBoundaries: z.boolean().default(true),
  font: library(Fonts).default(''),
  language: z.enum(['Native + English', 'Native only', 'English only']).default('Native + English'),
  hue: number(-180, 180).default(0),
  vibrance: number(-60, 60).default(0),
  tone: number(-100, 100).default(0),
  layers: z.record(z.string().regex(/^[\w .-]{1,100}$/), layerStyle).default({}),
  relief: number(0, 4).default(0),
  hillshade: pct.default(0),
  direction: number(0, 360).default(315),
  anchor: z.enum(['map', 'viewport']).default('viewport'),
  highlight: color.default('#fff5d2'),
  shadow: color.default('#1a2933'),
})
const camera = z.object({
  center: coords.default(PG_CENTER),
  zoom: number(0, 24).default(11),
  bearing: number(-360, 360).default(0),
  pitch: number(0, 85).default(0),
})
const settings = z.object({
  showSample: z.boolean().default(false),
  showMarkers: z.boolean().default(true),
  showPath: z.boolean().default(true),
  showAreas: z.boolean().default(true),
  showTitleChip: z.boolean().default(true),
  showStory: z.boolean().default(true),
  globe: z.boolean().default(false),
  focus: z.tuple([coords, coords]).optional(),
  mask: z.boolean().default(true),
  handles: z.boolean().default(true),
  shareTitle: title.default(''),
  description: body.default(''),
  icon: image.default(''),
  splash: image.default(''),
  menu: z.boolean().default(true),
  shareColor: color.default('#162a38'),
  shareBackground: color.default('#ffffff'),
})
const mapSchema = z
  .object({
    version: z.literal(2),
    meta: z.object({
      title: title.default('A walk through Prince George'),
      subtitle: title.default('From the river to the lookout'),
      template: z.enum(['classic', 'story', 'cards']).default('story'),
      storySizePercent: number(20, 70).default(35),
    }),
    studio: z.object({
      markers: z.array(marker),
      paths: z.array(path),
      areas: z.array(area).default([]),
      articles: z.array(article).default([]),
      styles: z.array(preset).default([]),
      assets: z.array(asset).default([]),
    }),
    theme: themeSchema,
    settings,
    camera,
  })
  .superRefine(({ studio: s }, ctx) => {
    const all = [...s.markers, ...s.paths, ...s.areas, ...s.articles, ...s.styles, ...s.assets]
    if (all.length > 10000 || new Set(all.map((v) => v.id)).size !== all.length)
      ctx.addIssue({ code: 'custom', message: 'Too many elements or duplicate IDs' })
    const refs = new Set([...s.markers, ...s.areas, ...s.paths].map((i) => i.id))
    if (s.articles.some((a) => a.links.some((k) => !refs.has(k))))
      ctx.addIssue({ code: 'custom', message: 'Article refers to an unknown location' })
  })
export type Design = z.infer<typeof mapSchema>
export type EditorMarker = z.infer<typeof marker>
export type EditorArea = z.infer<typeof area>
export type EditorPath = z.infer<typeof path>
export type Item = EditorMarker | EditorPath | EditorArea
export type Article = z.infer<typeof article>
export type Preset = z.infer<typeof preset>
export type Theme = Design['theme']
export type Kind = Preset['kind']
export type MarkerStyle = z.infer<typeof markerStyle>
export type PathStyle = z.infer<typeof pathStyle>
export type AreaStyle = z.infer<typeof areaStyle>
export type Texture = z.infer<typeof texture>
export type Studio = Design['studio']
export const newArticle = (data: Partial<Article> = {}) => article.parse({ id: id(), ...data })
export const newMarker = (lngLat: LngLat, opts: Partial<EditorMarker>) => marker.parse({ id: id(), lngLat, ...opts })
export const newPath = (points: LngLat[], opts: Partial<EditorPath>) => path.parse({ id: id(), points, ...opts })
export const newArea = (points: LngLat[], opts: Partial<EditorArea>) => area.parse({ id: id(), points, ...opts })
export const elements = (s: Studio): Item[] => [...s.markers, ...s.paths, ...s.areas]
export const kind = (item: Item): Kind => ('lngLat' in item ? 'markers' : 'holes' in item ? 'areas' : 'paths')
export const nameOf = (item: Item) => item.label || featureNames[item.type]
export const assetURL = (s: Studio, url: string) =>
  url.startsWith('asset:') ? (s.assets.find((a) => a.id === url.slice(6))?.url ?? '') : url
export function sample(template: Design['meta']['template'] = 'story'): Design {
  const markers = [
    {
      id: 'start',
      lngLat: [-122.815, 53.9225],
      label: 'Start',
      type: 'badge',
      iconDescription: 'mdi:flag',
      note: 'Begin beside the river.',
    },
    {
      id: 'river',
      lngLat: [-122.731, 53.9205],
      label: 'River',
      type: 'location_fill',
      iconDescription: 'mdi:waves',
      note: 'Follow the Fraser River south.',
    },
    {
      id: 'market',
      lngLat: [-122.7245, 53.8975],
      label: 'Market',
      type: 'location_fill',
      iconDescription: 'mdi:silverware-fork-knife',
      note: 'Stop for a bite at the market.',
    },
    {
      id: 'lookout',
      lngLat: [-122.804, 53.8865],
      label: 'Lookout',
      type: 'badge',
      iconDescription: 'mdi:camera',
      note: 'Look back over the city.',
    },
  ]
  return mapSchema.parse({
    version: 2,
    meta: { template },
    theme: {},
    settings: {},
    camera: {},
    studio: {
      markers,
      paths: [{ id: 'route', label: 'The route', type: 'dashedCurveArrow', points: markers.map((m) => m.lngLat) }],
      articles: [
        {
          id: 'walk',
          title: 'Along the Fraser',
          body: 'Start at the flag and follow the dashed route to the river. The pins mark stops along the way.',
          links: ['start', 'river', 'route'],
        },
        {
          id: 'town',
          title: 'Market to lookout',
          body: 'Take a break at the market, then head west for a view over Prince George.',
          links: ['market', 'lookout'],
        },
      ],
    },
  })
}

// Validate both links and file imports before replacing the active document.
// Older downloads used {lng,lat} path points, a partial theme and a pill named icon_fill.
export function parseDesign(input: unknown): Design {
  const raw = z
    .object({
      version: z.literal(2).optional(),
      studio: z
        .object({
          markers: z.array(z.looseObject({ type: z.string() })),
          paths: z.array(
            z.looseObject({
              points: z.array(
                z.union([
                  coords,
                  z.object({ lng: z.number(), lat: z.number() }).transform((p) => [p.lng, p.lat] as LngLat),
                ]),
              ),
            }),
          ),
        })
        .passthrough(),
    })
    .passthrough()
    .parse(input)
  const s = raw.studio
  return mapSchema.parse({
    settings: {},
    camera: {},
    theme: {},
    ...raw,
    version: 2,
    studio: {
      ...s,
      markers: s.markers.map((m) => (!raw.version && m.type === 'icon_fill' ? { ...m, type: 'badge' } : m)),
    },
  })
}
export function serializeEditorMap(doc: Design) {
  return {
    ...doc,
    studio: {
      ...doc.studio,
      paths: doc.studio.paths.map((p) => ({ ...p, points: p.points.map(([lng, lat]) => ({ lng, lat })) })),
    },
  }
}
export function legacyDesign(encoded: string): Design {
  const raw = JSON.parse(decodeURIComponent(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))))
  return mapSchema.parse({
    ...sample(),
    meta: { ...raw, template: raw.showStory === false ? 'classic' : 'story' },
    settings: { ...raw, showSample: true },
    theme: raw,
  })
}
export function removeItems(s: Studio, ids: Set<string>): Studio {
  const keep = (v: Item) => !ids.has(v.id)
  return {
    ...s,
    markers: s.markers.filter(keep),
    paths: s.paths.filter(keep),
    areas: s.areas.filter(keep),
    articles: s.articles.map((a) => ({ ...a, links: a.links.filter((key) => !ids.has(key)) })),
  }
}
