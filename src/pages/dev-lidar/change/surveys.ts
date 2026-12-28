import { validProposal, type CrownProposal, type applyCrownReviews } from '@/lib/forestry/crownReview'
import { crownDemos, timeDemos } from './demos'
import type { CrownModel } from '@/lib/forestry/crowns'
import { metrics, dates } from './observations'
import type { ComparisonMode } from '@/components/ui/map-comparison'
import { binaryGrid } from '@/lib/geo/observationGrid'
import { observations } from './landscape'

export const sites = {
  forest: { name: 'Forest', bearing: -29, scale: 1.15 },
  hillside: { name: 'Hillside', bearing: 153, scale: 1.05 },
  open: { name: 'Open slope', bearing: -28, scale: 1.14 },
}
export type Site = keyof typeof sites
export const surfaces = {
  points: 'Point cloud',
  landscape: 'Landscape',
  photo: 'Imagery only',
  rgb: 'Aerial points',
  shrubs: 'Shrub candidates',
  infrared: 'Infrared',
  trees: 'Modelled trees',
  fit: 'Crown fit',
  height: 'Height grid',
  ...metrics,
  low: 'Low returns',
  change: 'Height change',
}
export type Surface = keyof typeof surfaces
export type Flight = 0 | 1
export type View = {
  harvest?: true
  crowns?: CrownModel | 'reviewed'
  flight: Flight
  surface: Surface
  image?: string
  spectral?: string
}
export type Pair = [View, View]
export type Mode = ComparisonMode
export const flights = [
  { label: '25 Jul 2018', days: ['2018-07-25'], project: 'CA_NoCAL_Wildfires_PlumasNF_B2_2018' },
  { label: '22–25 Nov 2021', days: ['2021-11-22', '2021-11-24', '2021-11-25'], project: 'CA_SierraNevada_4_2022' },
] as const
export const sampleSize = 150_000
export type Scan = {
  proposals: CrownProposal[]
  review?: ReturnType<typeof applyCrownReviews>
  project: string
  days: string[]
  points: Int16Array
  ground: Int16Array
  canopy: Int16Array
  trees: [number, number, number, number, number][]
  total: number
  high: number
  low: number
  p95: number
}
type Packed = Omit<Scan, 'points' | 'ground' | 'canopy' | 'review' | 'proposals'> & {
  proposals?: CrownProposal[]
  points: string
  ground: string
  canopy: string
}
export type Tile = {
  id: Site
  site: [number, number]
  scans: [Scan, Scan]
  z: number
  residual: number
  cells: number
}
type FileTile = Omit<Tile, 'scans'> & { version: number; scans: [Packed, Packed] }

function unpack(data: string, size: number) {
  return binaryGrid(data, size, 'short')
}
export function decodeTile(id: Site, data: FileTile): Tile {
  if (
    data.version !== 1 ||
    data.id !== id ||
    data.site.length !== 2 ||
    !data.site.every(Number.isFinite) ||
    data.scans.length !== 2
  )
    throw Error('Unexpected LiDAR tile')
  function scan(i: Flight) {
    const source = data.scans[i]
    if (
      source.project !== flights[i].project ||
      source.days.join() !== flights[i].days.join() ||
      source.total < sampleSize ||
      (source.proposals !== undefined &&
        (!Array.isArray(source.proposals) || !source.proposals.every((p) => validProposal(p, 200)))) ||
      ![source.total, source.high, source.low, source.p95].every(Number.isFinite) ||
      !source.trees.every((t) => t.length === 5 && t.every(Number.isFinite) && t[3] > 0 && t[4] > 0)
    )
      throw Error('Unexpected survey in LiDAR tile')
    return {
      ...source,
      review: undefined,
      proposals: source.proposals ?? [],
      points: unpack(source.points, sampleSize * 4),
      ground: unpack(source.ground, 201 * 201),
      canopy: unpack(source.canopy, 200 * 200),
    }
  }
  const scans: [Scan, Scan] = [scan(0), scan(1)]
  const cells = scans[0].canopy.reduce((n, h, i) => n + Number(h >= 0 && scans[1].canopy[i] >= 0), 0)
  if (!cells || cells !== data.cells || !Number.isFinite(data.residual) || !Number.isFinite(data.z))
    throw Error('Inconsistent LiDAR coverage')
  return { ...data, scans }
}
// Both dates share the same local metre grid. Subtract only where both have support.
export function cellHeights(tile: Tile, index: number) {
  const a = tile.scans[0].canopy[index],
    b = tile.scans[1].canopy[index]
  return {
    before: a >= 0 ? a / 100 : null,
    after: b >= 0 ? b / 100 : null,
    change: a >= 0 && b >= 0 ? (b - a) / 100 : null,
  }
}
export function cellCenter(index: number) {
  return { east: (index % 200) - 99.5, north: Math.floor(index / 200) - 99.5 }
}

export function gridCSV(tile: Tile) {
  const rows = ['east_m,north_m,max_2018_m,max_2021_m,delta_2021_minus_2018_m']
  for (let i = 0; i < 40000; i++) {
    const { before, after, change } = cellHeights(tile, i)
    const { east, north } = cellCenter(i)
    rows.push([east, north, before, after, change].join(','))
  }
  return rows.join('\n')
}

export function viewLabel(view: View) {
  return view.surface === 'change' ? '2021 − 2018' : flights[view.flight].label
}
export function parseScene(params: URLSearchParams): { site: Site; mode: Mode; pair: Pair } {
  const demo = crownDemos.find((d) => d.id === params.get('demo'))
  if (demo) return { site: 'forest', mode: 'split', pair: demo.pair }
  function view(side: string, fallback: Flight): View {
    const crowns = params.get(side + 'Crowns')
    const [date, layer] = (params.get(side) ?? '').split('-')
    const flight = date === '2018' ? 0 : date === '2021' ? 1 : fallback
    const image = params.get(side + 'Image')
    const spectral = params.get(side + 'Sentinel')
    return {
      flight,
      ...(layer === 'landscape' && params.get(side + 'Harvest') === '1' ? { harvest: true as const } : {}),
      ...(crowns === 'original' || crowns === 'asymmetric' || crowns === 'reviewed' ? { crowns } : {}),
      ...(spectral && dates.includes(spectral) ? { spectral } : {}),
      ...(image && observations.some((o) => o.id === image) ? { image } : {}),
      surface: Object.prototype.hasOwnProperty.call(surfaces, layer) ? (layer as Surface) : 'points',
    }
  }
  const site = params.get('site') ?? ''
  const mode = params.get('mode')
  const timeDemo = timeDemos.find((d) => d.id === params.get('demo'))
  const pair: Pair = timeDemo?.pair ?? [view('left', 0), view('right', 1)]
  return {
    site: Object.prototype.hasOwnProperty.call(sites, site) ? (site as Site) : 'forest',
    pair,
    mode: mode === 'single' || mode === 'lens' || mode === 'replay' ? mode : 'split',
  }
}
export function sceneParams(site: Site, pair: Pair, mode: Mode) {
  const code = ({ flight, surface }: View) => `${flight === 0 ? 2018 : 2021}-${surface}`
  return {
    site,
    left: code(pair[0]),
    right: code(pair[1]),
    mode,
    ...(pair[0].harvest && pair[0].surface === 'landscape' ? { leftHarvest: '1' } : {}),
    ...(pair[1].harvest && pair[1].surface === 'landscape' ? { rightHarvest: '1' } : {}),
    ...(pair[0].crowns ? { leftCrowns: pair[0].crowns } : {}),
    ...(pair[1].crowns ? { rightCrowns: pair[1].crowns } : {}),
    ...(pair[0].spectral ? { leftSentinel: pair[0].spectral } : {}),
    ...(pair[1].spectral ? { rightSentinel: pair[1].spectral } : {}),
    ...(pair[0].image ? { leftImage: pair[0].image } : {}),
    ...(pair[1].image ? { rightImage: pair[1].image } : {}),
  }
}
