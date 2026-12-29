import { stemThemes, stemPairs } from '../stems/themes'
import { basinColour, flowClasses } from './drainage'
import type { Cell, Tree } from './inventory'
import { leader } from './model'
import type { Surface } from './grid'
import type { Terrain } from './terrain'

const green = ['#006100', '#619900', '#C5DB00', '#FFD900', '#FF8400', '#FF2600']
const blue = ['#2267a0', '#64adbc', '#adce98', '#f6dc6c', '#f88a40', '#cc302a']
const forest = ['#f1eedc', '#c1d793', '#78b771', '#378a6c', '#1c5e56', '#163840']
const massGreen = ['#b6dd89', '#74c475', '#31a367', '#087b57', '#035143', '#062b32']
const massBlue = ['#9ddfee', '#59c1d2', '#228eb6', '#2d60a4', '#413887', '#301945']
const grey = '#94a3b8'
const palette: Record<string, string> = {
  AT: '#e99f22',
  PL: '#538032',
  PLI: '#538032',
  SX: '#5149a7',
  SW: '#3688c4',
  SB: '#143b76',
  BL: '#ad5383',
  FDI: '#925431',
  EP: '#b2ba3b',
  CW: '#008786',
  HW: '#b67d45',
  UNK: grey,
}
export const species = (code: string) => palette[code] ?? (code ? '#613b32' : grey)
/** The classes the canopy and slope pictures are drawn in. */
export const surfaceClasses = () => ({
  canopy: { breaks: canopy, colors: chmColours },
  slope: { breaks: [10, 20, 30, 40, 60], colors: green },
})
function ramp(v: number | null, b: number[], colours: string[]) {
  if (v == null || !Number.isFinite(v)) return grey
  const i = b.findIndex((n) => v <= n)
  return colours[i < 0 ? b.length : i]
}
type Legend = [string, string][]
interface Theme {
  title: string
  review?: boolean
  legend: Legend
  cell?: (c: Cell) => string
  tree?: (t: Tree) => string
  radius?: (t: Tree) => number
  raster?: string
  terrain?: boolean
}
const key = (breaks: number[], colors: string[]): Legend =>
  colors.map((c, i) => [i === breaks.length ? '> ' + breaks[i - 1] : '≤ ' + breaks[i], c])
function field(title: string, get: (c: Cell) => number | null, breaks: number[], colors = green): Theme {
  return { title, legend: key(breaks, colors), cell: (c) => ramp(get(c), breaks, colors) }
}
const height = [5, 10, 15, 20, 25],
  density = [250, 500, 750, 1000, 1250],
  percent = [5, 20, 40, 60, 80],
  volume = [100, 200, 300, 400, 500]
const spKey: Legend = [
  ['AT', palette.AT],
  ['PL / PLI', palette.PL],
  ['SX', palette.SX],
  ['SW', palette.SW],
  ['SB', palette.SB],
  ['BL', palette.BL],
  ['FDI', palette.FDI],
  ['EP', palette.EP],
  ['CW', palette.CW],
  ['HW', palette.HW],
  ['Other', '#613b32'],
]
const winter: Record<string, string> = {
  Both: '#116652',
  'Canopy only': '#ed843c',
  'VRI only': '#574aa1',
  Neither: '#e6dfd2',
  Unknown: grey,
}
const canopy = [3, 10, 15, 25],
  chmColours = ['#ece9e1', '#ccdca5', '#80bb77', '#348369', '#124a4b']
const vri = (c: Cell) => (c.vriFraction >= 0.5 ? c.vri : null)
const share = (title: string, codes: string[]) =>
  field(title, (c) => (c.mix.UNK ? null : codes.reduce((n, k) => n + (c.mix[k] ?? 0), 0)), percent, forest)
function dots(title: string, k: 'biomass' | 'carbon', breaks: number[], colors: string[]): Theme {
  return {
    title,
    legend: key(breaks, colors),
    tree: (t) => ramp(t.mass?.[k] ?? null, breaks, colors),
    radius: (t) => Math.min(9, Math.max(1.6, 4 * Math.sqrt((t.mass?.[k] ?? 0) / breaks[2]))),
  }
}
const hybridMass = field(
  'Hybrid biomass · t/ha',
  (c) => (c.stock.hybrid ? c.stock.hybrid.biomass / c.ha : null),
  [25, 50, 100, 150, 200],
  massGreen,
)
const hybridCarbon = field(
  'Hybrid carbon · t C/ha',
  (c) => (c.stock.hybrid ? c.stock.hybrid.carbon / c.ha : null),
  [10, 25, 50, 75, 100],
  massBlue,
)
const dotMass = dots('Tree biomass · kg', 'biomass', [50, 100, 200, 350, 500], massGreen)
const dotCarbon = dots('Tree carbon · kg C', 'carbon', [25, 50, 100, 175, 250], massBlue)
const initial = ['Original crown', '#09486a'] as [string, string]
const newPeaks: Legend = [
  ['Review peak', '#e54e00'],
  ['Lower layer', '#a01484'],
]
const reviewTheme: Theme = {
  title: 'Original and review dots',
  review: true,
  tree: () => initial[1],
  radius: () => 3.9,
  legend: [initial, ...newPeaks],
}
export const reviewColour = (lower: boolean) => newPeaks[lower ? 1 : 0][1]
export const themes: Record<string, Theme> = {
  net: field('Net volume · m³/ha', (c) => c.summary?.values.net ?? null, volume),
  ...Object.fromEntries(
    Object.entries(stemThemes).map(([id, { title, legend, colour }]) => [
      id,
      {
        title,
        legend,
        tree: (t: Tree) => colour(t.stem),
        radius: () => 4,
      },
    ]),
  ),
  original: { title: 'Original crowns', tree: () => initial[1], radius: () => 3.9, legend: [initial] },
  review: reviewTheme,
  extra: { title: 'Review dots only', review: true, legend: newPeaks },
  photos: { ...reviewTheme, title: 'Review dots on imagery' },
  reviewHeight: { ...reviewTheme, title: 'Review dots on canopy', raster: 'chm' },
  dotMass,
  dotCarbon,
  hybridMass,
  hybridCarbon,
  massOverlay: {
    ...hybridMass,
    title: 'Tree dots on hybrid biomass · t/ha',
    tree: (t) => (t.mass ? '#122024' : grey),
    radius: dotMass.radius,
  },
  carbonOverlay: {
    ...hybridCarbon,
    title: 'Tree dots on hybrid carbon · t C/ha',
    tree: (t) => (t.mass ? '#122024' : grey),
    radius: dotCarbon.radius,
  },
  merch: field('Merchantable stems/ha', (c) => c.summary?.values.merch ?? null, density, blue),
  piece: field('Net piece · m³/stem', (c) => c.summary?.values.piece ?? null, [0.2, 0.4, 0.6, 1, 2]),
  basal: field('Basal area · m²/ha', (c) => c.summary?.values.basal ?? null, [10, 25, 40, 55, 70]),
  gross: field('Gross volume · m³/ha', (c) => c.summary?.values.gross ?? null, volume),
  sph: field('Stems >10 m/ha', (c) => c.summary?.values.sph ?? null, density, blue),
  aba: field('Area-only stems/ha', (c) => c.abaSph, density, blue),
  itc: field('Crown peaks/ha · full cell', (c) => (c.support === 'missing' ? null : c.x[5]), density, blue),
  suppressed: field('Suppressed stems/ha', (c) => c.summary?.values.suppressed ?? null, [10, 25, 50, 100, 200]),
  dbh: field('Mean diameter · cm', (c) => c.summary?.values.dbh ?? null, [10, 15, 20, 25, 35]),
  top: field('Top height · m', (c) => c.summary?.values.top ?? null, height),
  coverage: {
    title: 'Calibration and coverage',
    legend: [
      ['Within', '#198064'],
      ['Outside', '#dd7020'],
      ['No >10 m', '#e8ddc9'],
    ],
    cell: (c) => (c.summary ? (c.outside ? '#dd7020' : '#198064') : c.support === 'open' ? '#e8ddc9' : grey),
  },
  chm: { title: 'Canopy height · m', raster: 'chm', legend: key(canopy, chmColours) },
  canopy: {
    title: 'Canopy >3 m',
    raster: 'canopy',
    legend: [
      ['≤ 3 m', '#3781aa'],
      ['> 3 m', '#f99638'],
    ],
  },
  crowns: {
    title: 'Crown outlines · m',
    raster: 'crowns',
    tree: (t) => ramp(t.h, height, green),
    legend: key(height, green),
  },
  species: { title: 'Crown species proxy', tree: (t) => species(t.species), legend: spKey },
  treeVolume: {
    title: 'Crown gross · m³',
    tree: (t) => ramp(t.cut?.merchantableM3 ?? null, [0.1, 0.2, 0.4, 0.6, 0.8], green),
    legend: key([0.1, 0.2, 0.4, 0.6, 0.8], green),
  },
  leading: { title: 'Leading VRI species', legend: spKey, cell: (c) => species(leader(c.mix)) },
  aspen: share('Aspen · AT %', ['AT']),
  black: share('Black spruce · SB %', ['SB']),
  white: share('White spruce · SW %', ['SW']),
  spruce: share('Hybrid spruce · SX %', ['SX']),
  pine: share('Lodgepole pine · PL + PLI %', ['PL', 'PLI', 'PLC']),
  live: field('VRI live stems/ha', (c) => vri(c)?.live ?? null, density, blue),
  dead: field('VRI dead stems/ha', (c) => vri(c)?.dead ?? null, [5, 10, 25, 50, 100]),
  age: field('VRI age · yr', (c) => vri(c)?.age ?? null, [20, 40, 60, 80, 120], forest),
  closure: field('VRI closure · %', (c) => vri(c)?.closure ?? null, percent, forest),
  cover: field('Canopy cover >3 m · %', (c) => c.cover, percent, forest),
  biomass: field('VRI aboveground · t/ha', (c) => vri(c)?.biomass ?? null, [25, 50, 100, 150, 200], massGreen),
  carbon: field('VRI carbon · t C/ha', (c) => c.carbon, [10, 25, 50, 75, 100], massBlue),
  winter: { title: 'Winter cover screen', legend: Object.entries(winter), cell: (c) => winter[c.winter] },
  vri: { title: 'VRI polygons', legend: [], raster: 'vri' },
  stands: { title: 'Proposed stands', legend: [], raster: 'stands' },
  imagery: { title: 'Imagery', legend: [] },
  dem: { title: 'Relief · 1 m contours', raster: 'dem', terrain: true, legend: [] },
  coarse: { title: 'Relief · 20 m contours', raster: 'coarse', terrain: true, legend: [] },
  dsm: {
    title: 'Surface · elevation',
    raster: 'dsm',
    terrain: true,
    legend: [
      ['Local low', '#163840'],
      ['Local high', '#f1eedc'],
    ],
  },
  slope: { title: 'Slope · %', raster: 'slope', terrain: true, legend: key([10, 20, 30, 40, 60], green) },
  flow: {
    title: 'D8 drainage · m²',
    raster: 'flow',
    terrain: true,
    legend: [
      ...flowClasses.map(({ min, colour }): [string, string] => ['≥ ' + min + ' m²', colour]),
      ['Selected basin', basinColour],
    ],
  },
}
export const panels: Record<string, { title: string; maps: string[] }> = {
  single: { title: 'Single map', maps: [] },
  ...stemPairs,
  stemChecks: { title: 'DBH change and inspections', maps: ['stemDelta', 'stemInspection'] },
  stemShape: { title: 'Lower lean and curvature', maps: ['stemLean', 'stemCurve'] },
  standMetrics: { title: 'Stand height and density', maps: ['top', 'sph'] },
  beforeAfter: { title: 'Original and second pass', maps: ['original', 'review'] },
  speciesShares: { title: 'Species shares', maps: ['aspen', 'black', 'white', 'pine'] },
  traces: { title: 'Contour, flow and slope', maps: ['dem', 'flow', 'slope', 'imagery'] },
  crownLayers: { title: 'Canopy and crown layers', maps: ['imagery', 'chm', 'crowns', 'species'] },
  stocks: { title: 'Biomass and carbon', maps: ['dotMass', 'hybridMass', 'dotCarbon', 'hybridCarbon'] },
  compareCarbon: { title: 'Carbon · trees and hybrid', maps: ['dotCarbon', 'hybridCarbon'] },
  vriStock: { title: 'Hybrid and VRI', maps: ['hybridMass', 'biomass', 'hybridCarbon', 'carbon'] },
  structure: { title: 'Inventory comparison', maps: ['live', 'basal', 'leading', 'species'] },
  yield: { title: 'Timber comparison', maps: ['live', 'merch', 'piece', 'net'] },
  methods: { title: 'Estimation methods', maps: ['itc', 'aba', 'sph', 'suppressed'] },
  trees: { title: 'Crown comparison', maps: ['crowns', 'species', 'treeVolume', 'net'] },
  cover: { title: 'Winter cover', maps: ['imagery', 'chm', 'closure', 'winter'] },
  delineation: { title: 'Stand boundaries', maps: ['vri', 'stands'] },
  contours: { title: 'Contour intervals', maps: ['coarse', 'dem'] },
  exploded: { title: 'Exploded surfaces', maps: ['dem', 'dsm', 'chm'] },
  stack: { title: 'Surface comparison', maps: ['dem', 'dsm', 'chm', 'slope'] },
}
export function pixelsFor(s: Surface, t: Terrain, mode: string, basin?: Uint8Array) {
  const data = new Uint8ClampedArray(s.canopy.length * 4)
  const cache = new Map<string, number>()
  let min = Infinity,
    max = -Infinity
  if (mode === 'dsm' && s.ground)
    for (let i = 0; i < s.canopy.length; i++) {
      const z = s.ground[i] + s.canopy[i]
      if (Number.isFinite(z)) {
        min = Math.min(min, z)
        max = Math.max(max, z)
      }
    }
  const levels = Array.from({ length: 5 }, (_, i) => min + ((i + 1) * (max - min)) / 6)
  for (let i = 0; i < s.canopy.length; i++) {
    const h = s.canopy[i]
    let colour: string
    if (['chm', 'crowns', 'vri', 'stands', 'canopy'].includes(mode)) {
      if (!Number.isFinite(h)) continue
      colour = mode === 'canopy' ? (h > 3 ? '#f99638' : '#3781aa') : ramp(h, canopy, chmColours)
    } else {
      if (!t || !s.ground || !Number.isFinite(s.ground[i])) continue
      const z = s.ground[i]
      if (mode === 'slope') colour = ramp(t.slope[i], [10, 20, 30, 40, 60], green)
      else if (mode === 'dsm')
        colour = ramp(h + z, levels, ['#163840', '#1c5e56', '#378a6c', '#78b771', '#c1d793', '#f1eedc'])
      else if (mode === 'flow' && basin?.[i]) colour = basinColour
      else {
        const step = mode === 'coarse' ? 20 : 1
        const contour =
          mode !== 'flow' &&
          [i - s.width, i - 1].some(
            (j) => Number.isFinite(s.ground![j]) && Math.floor(z / step) !== Math.floor(s.ground![j] / step),
          )
        const shade = t.shade[i] || 170
        const v = mode === 'flow' ? 142 + 0.44 * shade : contour ? 50 : shade
        data.set([v, v, v, 255], i * 4)
        continue
      }
    }
    if (!cache.has(colour)) cache.set(colour, parseInt(colour.slice(1), 16))
    const c = cache.get(colour)!
    data[i * 4] = c >> 16
    data[i * 4 + 1] = (c >> 8) & 255
    data[i * 4 + 2] = c & 255
    data[i * 4 + 3] = 255
  }
  return data
}
