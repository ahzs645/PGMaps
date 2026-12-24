/** What the Brazil infrastructure map draws and says, apart from React: flows by half-hour, colours, search. DOM-free. */
import type { MapFeatureStateById } from '@pgmaps/geo-toolkit/map/map-feature-state'
import type { MapStyleExpression } from '@pgmaps/geo-toolkit/map/layers/types'
import { OUT_SHARE } from './conditions'
import type { Day, Fuel, GenerationSource, Line, Sector } from './data'

export const SLOTS = 48
const MISSING = -32768
/** Under this a line counts as idle: it keeps its thin trace. */
export const IDLE_MW = 5
/** The moving dashes start here, so a trickle does not look like a corridor. */
export const MOVING_MW = 60

/** `flow.bin`: little-endian 16-bit MW, 48 half-hours a row. */
export function readFlow(bytes: Uint8Array): Int16Array {
  if (bytes.byteLength % (SLOTS * 2)) throw new Error('The line flows are cut short')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return Int16Array.from({ length: bytes.byteLength / 2 }, (_, i) => view.getInt16(i * 2, true))
}

/** Scheduled MW on a line, positive along its drawn direction; null where the programme has none. */
export function flowAt(flow: Int16Array | null, row: number, slot: number): number | null {
  if (!flow || row < 0) return null
  const mw = flow[row * SLOTS + slot]
  return mw === undefined || mw === MISSING ? null : mw
}

/** Share of the line's rating in use, or null where either is unknown. */
export const loading = (mw: number | null, mva: number | null) => (mw === null || !mva ? null : Math.abs(mw) / mva)

/** Every line's feature state at one half-hour: size, share of its rating (-1 with no rating) and which way it runs. */
export function flowState(lines: readonly Line[], flow: Int16Array, slot: number): MapFeatureStateById {
  const state: Record<string, { mw: number; load: number; way: number }> = {}
  lines.forEach((line, id) => {
    const mw = flowAt(flow, line.row, slot)
    if (mw === null) return
    state[id] = {
      mw: Math.abs(mw),
      load: loading(mw, line.mva) ?? -1,
      way: mw > MOVING_MW ? 1 : mw < -MOVING_MW ? -1 : 0,
    }
  })
  return state
}

const sao = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
/** The half-hour it is in São Paulo now, 0 to 47. */
export function currentSlot(now = new Date()): number {
  const [hour, minute] = sao.format(now).split(':').map(Number)
  return hour * 2 + (minute >= 30 ? 1 : 0)
}
export const slotLabel = (slot: number) => `${String(Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}`

export const GENERATION_ORDER: readonly GenerationSource[] = ['hydro', 'wind', 'solar', 'rooftop', 'thermal', 'nuclear']
export const totalMw = (day: Day, slot: number) =>
  GENERATION_ORDER.reduce((sum, source) => sum + (day.generation[source][slot] ?? 0), 0)

export type Bilingual = readonly [en: string, pt: string]

export const VOLTAGES: ReadonlyArray<{ from: number; color: string; label: Bilingual }> = [
  { from: 0, color: '#8a8655', label: ['Up to 230 kV', 'Até 230 kV'] },
  { from: 345, color: '#a8a263', label: ['345 kV', '345 kV'] },
  { from: 440, color: '#cbc37c', label: ['440 kV', '440 kV'] },
  { from: 500, color: '#f1e991', label: ['500 to 525 kV', '500 a 525 kV'] },
  { from: 600, color: '#ffffff', label: ['600 to 800 kV', '600 a 800 kV'] },
]
export const LOADINGS: ReadonlyArray<{ from: number; color: string; label: Bilingual }> = [
  { from: -1, color: '#8fa3ad', label: ['Rating unknown', 'Capacidade desconhecida'] },
  { from: 0, color: '#a19b60', label: ['Up to 50% of its rating', 'Até 50% da capacidade'] },
  { from: 0.5, color: '#f1e991', label: ['50% to 80%', '50% a 80%'] },
  { from: 0.8, color: '#ff8f0f', label: ['Over 80%', 'Mais de 80%'] },
]
export const FUELS: Record<Fuel, { color: string; label: Bilingual }> = {
  hydro: { color: '#3485e4', label: ['Hydro', 'Hídrica'] },
  wind: { color: '#1ba888', label: ['Wind', 'Eólica'] },
  solar: { color: '#c79200', label: ['Solar', 'Solar'] },
  fossil: { color: '#d8483c', label: ['Fossil', 'Fóssil'] },
  biomass: { color: '#8f6fe8', label: ['Biomass', 'Biomassa'] },
  nuclear: { color: '#d95f9a', label: ['Nuclear', 'Nuclear'] },
}
export const FUEL_KEYS = Object.keys(FUELS) as Fuel[]
export const GENERATION: Record<GenerationSource, { color: string; label: Bilingual }> = {
  hydro: FUELS.hydro,
  wind: FUELS.wind,
  solar: { color: '#c79200', label: ['Solar farms', 'Usinas solares'] },
  rooftop: { color: '#e5bd4a', label: ['Rooftop solar', 'Solar em telhados'] },
  thermal: { color: '#d8483c', label: ['Thermal', 'Térmica'] },
  nuclear: FUELS.nuclear,
}
export const SECTORS: Record<Sector, { color: string; core: string; label: Bilingual }> = {
  energy: { color: '#111111', core: '#f1e991', label: ['Energy', 'Energia'] },
  oil: { color: '#c4122f', core: '#ffffff', label: ['Oil and gas', 'Petróleo e gás'] },
  mining: { color: '#6d3a1c', core: '#ffffff', label: ['Mining', 'Mineração'] },
  agro: { color: '#006a3d', core: '#ffffff', label: ['Agribusiness', 'Agroindústria'] },
  industry: { color: '#f26a12', core: '#000000', label: ['Industry', 'Indústria'] },
  logistics: { color: '#0b4ea2', core: '#ffffff', label: ['Logistics', 'Logística'] },
}
export const SECTOR_KEYS = Object.keys(SECTORS) as Sector[]

/** `['step', input, first, from, colour, …]` from a list of classes. */
const steps = (input: MapStyleExpression, classes: ReadonlyArray<{ from: number; color: string }>) => [
  'step',
  input,
  classes[0].color,
  ...classes.slice(1).flatMap(({ from, color }) => [from, color]),
]
const state = (key: string) => ['coalesce', ['feature-state', key], 0]
const byZoom = (stops: ReadonlyArray<readonly [zoom: number, value: unknown]>) => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops.flat(),
]

/** The transmission lines' paint for each way of reading them. The flow one follows `flowState`. */
export const LINE_PAINT = {
  flow: {
    color: steps(state('load'), LOADINGS),
    opacity: ['case', ['>', state('mw'), IDLE_MW], 0.95, 0.3],
    width: byZoom(
      [
        [3, 0.7],
        [7, 1.5],
        [12, 2.4],
      ].map(([zoom, k]) => [
        zoom,
        ['interpolate', ['linear'], state('mw'), 0, 0.8 * k, 500, 1.8 * k, 2000, 3.8 * k, 6000, 7 * k],
      ]),
    ),
  },
  voltage: {
    color: steps(['get', 'kv'], VOLTAGES),
    opacity: 0.95,
    width: byZoom([
      [3, ['case', ['>=', ['get', 'kv'], 500], 1.3, 0.7]],
      [12, ['case', ['>=', ['get', 'kv'], 500], 5, 3]],
    ]),
  },
} as const
/** The light round a line in the story, following its MW. */
export const GLOW_PAINT = {
  color: ['case', ['>=', state('load'), 0.5], '#ff9d3c', '#ffd873'],
  opacity: ['interpolate', ['linear'], state('mw'), 60, 0, 400, 0.5, 2000, 0.7],
  width: byZoom(
    [
      [3, 1],
      [7, 2.2],
      [12, 3.4],
    ].map(([zoom, k]) => [
      zoom,
      ['interpolate', ['linear'], state('mw'), 0, 2 * k, 400, 6 * k, 2000, 10 * k, 6000, 14 * k],
    ]),
  ),
  blur: byZoom([
    [3, 5],
    [12, 14],
  ]),
} as const
/** `opacity` for the lines lit, `rest` for the others; every line when none is singled out. */
export const litOpacity = (opacity: MapStyleExpression | number, lit: readonly number[] | null, rest: number) =>
  lit ? ['case', ['in', ['get', 'id'], ['literal', [...lit]]], opacity, rest] : opacity
export type LineMode = keyof typeof LINE_PAINT

/** The lines' opacity on the open map: from afar only the main corridors stand out, the rest a faint web. */
export const LINE_OPACITY: Record<LineMode, MapStyleExpression> = {
  flow: byZoom([
    [4, ['case', ['>=', state('mw'), 1000], 0.95, ['>=', state('mw'), 500], 0.45, 0.14]],
    [6, LINE_PAINT.flow.opacity],
  ]),
  voltage: byZoom([
    [4, ['case', ['>=', ['get', 'kv'], 500], 0.9, 0.2]],
    [6, LINE_PAINT.voltage.opacity],
  ]),
}
/** A record shows from its own zoom (`detail.ts`) in. */
const REVEALED = ['>=', ['zoom'], ['get', 'from']]
/** The large assets of the sectors ticked. Some sectors singled out show whole at any zoom. */
export const assetFilter = (sectors: readonly Sector[]): MapStyleExpression => [
  'all',
  ['in', ['get', 'sector'], ['literal', [...sectors]]],
  ...(sectors.length < SECTOR_KEYS.length ? [] : [REVEALED]),
]
/** Substations by voltage as they come on with the zoom, or, once asked for by hand, the main ones at any zoom. */
export const substationFilter = (asked: boolean): MapStyleExpression =>
  asked
    ? ['any', ['>=', ['get', 'kv'], 230], ['>=', ['zoom'], 6]]
    : ['>=', ['get', 'kv'], ['step', ['zoom'], 500, 7, 230, 10, 100, 11, 0]]
/** By themselves, detections by a line come on first and the rest closer in; asked for by hand, all of them thinned by room. */
export const fireFilter = (asked: boolean): MapStyleExpression => [
  'all',
  REVEALED,
  ...(asked ? [] : [['>=', ['zoom'], ['case', ['==', ['get', 'near'], 1], 6, 8]]]),
]
/** A name without what the register adds in brackets, such as a former one. */
export const shortName = (name: string) => name.replace(/ \(.*\)$/, '')

export const FIRE_COLOR = '#ff5a1f'
/** A detection's square by how many there were at the place, like heat in a thermal image. */
export const HEAT = [
  { from: 1, color: '#f0441e' },
  { from: 3, color: '#ff9a2e' },
  { from: 8, color: '#ffe27a' },
] as const
/**
 * The light along a line where fire was within 2 km. From zoom 9 it is as wide as those 4 km are on the ground (at 8
 * degrees south, about the middle of the grid's fires); from further out it is widened to be seen.
 */
export const EXPOSED_PAINT = {
  width: ['interpolate', ['exponential', 2], ['zoom'], 5, 9, 9, 26, 13, 416],
  blur: ['interpolate', ['exponential', 2], ['zoom'], 5, 6, 9, 12, 13, 90],
  opacity: byZoom([
    [5, 0.85],
    [9, 0.5],
    [10.5, 0.3],
    [13, 0.16],
  ]),
}
export const OUT_COLOR = '#ff8f0f'
const IS_OUT = ['>=', ['get', 'out'], OUT_SHARE]

/** The plants named: the giants from afar, smaller ones closer in, and one with much of it out a little sooner. */
export const NAMED_PLANTS: MapStyleExpression = [
  'any',
  ['>=', ['get', 'mw'], ['step', ['zoom'], 3400, 4, 1500, 5, 1000, 6, 300, 7, 100, 8, 30, 10, 5, 12, 0]],
  ['all', IS_OUT, ['>=', ['get', 'mw'], ['step', ['zoom'], 1500, 5, 500, 6, 200, 7, 0]]],
]
/** A plant's name and size, and how much of it is out where that is much. `out` is the word for it, or null to leave it off. */
export const plantLabel = (locale: string, out: string | null): MapStyleExpression => {
  const number = (value: unknown, digits: number) => ['number-format', value, { locale, 'max-fraction-digits': digits }]
  const mw = ['get', 'mw']
  return [
    'format',
    ['get', 'name'],
    {},
    '\n',
    {},
    ['case', ['>=', mw, 1000], ['concat', number(['/', mw, 1000], 1), ' GW'], ['concat', number(mw, 1), ' MW']],
    { 'font-scale': 0.85 },
    [
      'case',
      out === null ? false : IS_OUT,
      ['concat', '\n', ['to-string', ['round', ['*', ['get', 'out'], 100]]], '% ', out ?? ''],
      '',
    ],
    { 'font-scale': 0.85, 'text-color': '#ffb45e' },
  ]
}

/** The dashes ride inside the line they show, so they are a little thinner. */
export const DASH_WIDTH = byZoom(
  [
    [3, 0.5],
    [7, 1],
    [12, 1.6],
  ].map(([zoom, k]) => [
    zoom,
    ['interpolate', ['linear'], state('mw'), 0, 0.6 * k, 500, 1.4 * k, 2000, 2.8 * k, 6000, 5 * k],
  ]),
)
export const dashOpacity = (way: 1 | -1) =>
  byZoom([
    [4, ['case', ['all', ['==', state('way'), way], ['>=', state('mw'), 1000]], 0.85, 0]],
    [5, ['case', ['==', state('way'), way], 0.85, 0]],
  ])

/** One dash pattern (4 on, 3 off) at 14 steps of its 7-unit cycle: shown in turn, the dashes travel. */
export const DASH_FRAMES: readonly number[][] = Array.from({ length: 14 }, (_, i) => {
  const t = (i / 14) * 7
  return t < 4 ? [0, t, 3, 4 - t] : [t - 4, 4, 7 - t, 0]
})

/** A plant's circle grows with the square root of its MW, so its area reads as its size. `k` scales them all. */
const plantRadii = (k: number) =>
  [
    [3, ['interpolate', ['linear'], ['sqrt', ['get', 'mw']], 0, 0.6 * k, 10, 2 * k, 106, 13 * k]],
    [10, ['interpolate', ['linear'], ['sqrt', ['get', 'mw']], 0, 3.5 * k, 10, 8 * k, 106, 42 * k]],
  ] as const
export const PLANT_RADIUS = byZoom(plantRadii(1))
export const STORY_PLANT_RADIUS = byZoom(plantRadii(1.5))
/** The gauge round a plant with much of it out: an image whose ring has this radius in pixels at size 1. */
export const GAUGE_RADIUS = 26
export const GAUGE_STEPS = 20
export const GAUGE_LAYOUT = {
  image: ['concat', 'brazil-out-', ['to-string', ['max', 1, ['round', ['*', ['get', 'out'], GAUGE_STEPS]]]]],
  // Clear of the plant's own circle, and never too small to read.
  size: byZoom(plantRadii(1).map(([zoom, radius]) => [zoom, ['/', ['max', 7, ['+', 3, radius]], GAUGE_RADIUS]])),
}
export const FUEL_COLOR = [
  'match',
  ['get', 'fuel'],
  ...FUEL_KEYS.flatMap((fuel) => [fuel, FUELS[fuel].color]),
  '#888888',
]
/**
 * The plants drawn: the fuels ticked, and only operating ones unless works and licences are asked for. With every fuel
 * on, each comes in at its own zoom; a fuel singled out shows all its plants at any zoom.
 */
export const plantFilter = (fuels: readonly Fuel[], planned: boolean, minMw = 0): MapStyleExpression => [
  'all',
  ['in', ['get', 'fuel'], ['literal', [...fuels]]],
  ...(planned ? [] : [['==', ['get', 'phase'], 0]]),
  ...(minMw ? [['>=', ['get', 'mw'], minMw]] : []),
  ...(fuels.length < FUEL_KEYS.length ? [] : [REVEALED]),
]

export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export interface SearchEntry<T = unknown> {
  name: string
  /** `name` folded, kept so thousands of names are folded once. */
  key: string
  item: T
}
export const searchEntries = <T extends { name: string }>(items: readonly T[]): SearchEntry<T>[] =>
  items.map((item) => ({ name: item.name, key: fold(item.name), item }))

/**
 * Entries whose name holds every word typed, accents and case aside: names that start with the text first, then those
 * with a word starting with it, each in the list's own order.
 */
export function searchNames<T>(entries: readonly SearchEntry<T>[], text: string, limit: number): SearchEntry<T>[] {
  const query = fold(text.trim())
  if (query.length < 2) return []
  const words = query.split(/\s+/)
  const ranks: SearchEntry<T>[][] = [[], [], []]
  for (const entry of entries) {
    if (!words.every((word) => entry.key.includes(word))) continue
    ranks[entry.key.startsWith(query) ? 0 : entry.key.includes(' ' + query) ? 1 : 2].push(entry)
    if (ranks[0].length >= limit) break
  }
  return ranks.flat().slice(0, limit)
}
