import {
  findStreetSlot,
  fitStreetBands,
  layoutStreetBands,
  moveStreetDivider,
  streetClearance,
} from '@pgmaps/geo-toolkit/planning'
import { formatNumber } from '@/lib/format'

// Local design assumptions. These widths and buffers are not regulatory limits.
function zone(label: string, color: string, width: number, minimum: number, level: number, directed = false) {
  return { label, color, width, minimum, level, directed }
}

export const zones = {
  walk: zone('Sidewalk', '#e8d8b8', 3, 1.8, 0.15),
  frontage: zone('Frontage', '#ebbc97', 2.5, 1.5, 0.15),
  furniture: zone('Street furniture', '#c8bbab', 2, 1.5, 0.15),
  shared: zone('Shared path', '#becec3', 4, 3, 0.1),
  trees: zone('Tree row', '#9abc75', 2, 1.8, 0.15),
  rain: zone('Rain garden', '#82b386', 2.5, 1.5, -0.2),
  median: zone('Median', '#b4cc84', 2, 1, 0.15),
  cycle: zone('Cycle track', '#5ab8ad', 2, 1.5, 0.08, true),
  twoWay: zone('Two-way cycle track', '#52aa9a', 3.5, 3, 0.08),
  buffer: zone('Bollard buffer', '#c7cecd', 1, 0.5, 0.05),
  parking: zone('Parking', '#9da8b1', 2.5, 2.2, 0, true),
  drive: zone('Travel lane', '#788799', 3.25, 2.8, 0, true),
  turn: zone('Turn lane', '#8b97a4', 3, 2.8, 0, true),
  bus: zone('Bus lane', '#ca7765', 3.5, 3.2, 0, true),
  tram: zone('Tram line', '#ad95bd', 3.5, 3.2, 0, true),
  island: zone('Transit platform', '#deb770', 3, 2.4, 0.25),
}

export const blockTypes = { parklet: 'Parklet', trees: 'Tree pocket', loading: 'Loading space', furniture: 'Bench' }
export const networks = {
  water: { label: 'Water', color: '#1971b1', radius: 0.18, depth: 1.6 },
  storm: { label: 'Storm drain', color: '#158278', radius: 0.4, depth: 2.1 },
  sewer: { label: 'Sanitary sewer', color: '#9a5b37', radius: 0.28, depth: 2.6 },
  power: { label: 'Power', color: '#ca5446', radius: 0.14, depth: 1 },
  telecom: { label: 'Telecom', color: '#8563b2', radius: 0.12, depth: 0.8 },
}

export type ZoneKind = keyof typeof zones
export type UtilityKind = keyof typeof networks
export type Block = { kind: keyof typeof blockTypes; start: number; length: number }
export interface Zone {
  kind: ZoneKind
  width: number
  direction: 1 | -1
  level: number
  locked: boolean
  blocks: Block[]
}

export type Frontage = { floors: number; setback: number; use: 'shops' | 'homes' | 'office' }
export type Utility = { kind: UtilityKind; fraction: number; depth: number }
export interface StreetProfile {
  name: string
  width: number
  length: number
  bands: Zone[]
  left: Frontage
  right: Frontage
  crosswalk: boolean
  utilities: Utility[]
}

export const maxZones = 20
export const maxBlocks = 6
export const maxUtilities = 12
export const bandMin = 0.25
export const bandMax = 12
export const streetMax = maxZones * bandMax
export const cm = (n: number) => Math.round(n * 100) / 100
export const number = (n: number) => formatNumber(n, { maximumFractionDigits: 2 })
export const distance = (n: number) => `${number(n)} m`

export function makeZone(kind: ZoneKind, direction: 1 | -1 = 1, width = zones[kind].width): Zone {
  return { kind, direction, width, level: zones[kind].level, locked: false, blocks: [] }
}

const z = makeZone
const pair = (kind: ZoneKind) => [z(kind, -1), z(kind)]
export const presets: Record<string, Zone[]> = {
  'Main street': [
    z('walk'),
    z('trees'),
    z('cycle', -1),
    z('buffer'),
    z('drive', -1),
    z('median'),
    z('drive'),
    z('parking'),
    z('trees'),
    z('walk'),
  ],
  'Residential street': [z('walk', 1, 2), z('trees'), ...pair('drive'), z('parking'), z('trees'), z('walk', 1, 2)],
  'Commercial avenue': [
    z('frontage'),
    z('walk'),
    z('parking', -1),
    ...pair('drive'),
    z('turn'),
    z('parking'),
    z('walk'),
    z('frontage'),
  ],
  'Cycle boulevard': [z('walk'), z('trees'), z('twoWay'), z('buffer'), ...pair('drive'), z('rain'), z('walk')],
  'Transit street': [z('walk'), z('island'), z('bus', -1), ...pair('drive'), z('bus'), z('island'), z('walk')],
  'Tram mall': [z('walk'), z('furniture'), z('island'), ...pair('tram'), z('island'), z('trees'), z('walk')],
  Greenway: [z('trees'), z('shared'), z('rain'), z('twoWay'), z('trees')],
  'Pedestrian plaza': [z('frontage'), z('trees'), z('walk', 1, 5), z('furniture'), z('trees'), z('frontage')],
  'Empty profile': [],
}

export function presetProfile(name = 'Cedar Avenue', preset = 'Main street'): StreetProfile {
  const bands = presets[preset].map((band) => ({ ...band, blocks: [] }))
  return {
    name,
    width: cm(layoutStreetBands(bands).width) || 24,
    length: 32,
    left: { floors: 3, setback: 1.5, use: 'shops' },
    right: { floors: 2, setback: 2, use: 'homes' },
    crosswalk: true,
    bands,
    utilities: [],
  }
}

/** Map handoff shows the actual occupied footprint, including any overrun. */
export function streetBands(profile: StreetProfile) {
  return profile.bands.map(({ width, kind }) => ({ width, label: zones[kind].label, color: zones[kind].color }))
}

export function mirrorStreet(profile: StreetProfile): StreetProfile {
  return {
    ...profile,
    bands: [...profile.bands]
      .reverse()
      .map((band) => (zones[band.kind].directed ? { ...band, direction: band.direction === 1 ? -1 : 1 } : band)),
    left: profile.right,
    right: profile.left,
    utilities: profile.utilities.map((utility) => ({
      ...utility,
      fraction: Number((1 - utility.fraction).toFixed(6)),
    })),
  }
}

function adjustable(bands: Zone[], fit = false) {
  // Manual edits may go below an advisory width. Automatic fitting never
  // narrows such a band further or silently creates a new shortfall.
  return bands.map(({ kind, width, locked }) => ({
    width,
    minWidth: fit ? Math.min(width, zones[kind].minimum) : bandMin,
    maxWidth: bandMax,
    locked,
  }))
}

export function withWidths(bands: Zone[], widths: number[]) {
  return bands.map((band, i) => ({ ...band, width: cm(widths[i]) }))
}

export function fitProfile(profile: StreetProfile) {
  const fit = fitStreetBands(adjustable(profile.bands, true), profile.width, 0.01)
  return fit.fits ? withWidths(profile.bands, fit.widths) : null
}

export function shiftDivider(bands: Zone[], index: number, shift: number) {
  return withWidths(bands, moveStreetDivider(adjustable(bands), index, cm(shift)))
}

export function acceptsBlocks(kind: ZoneKind) {
  return ['parking', 'frontage', 'furniture', 'trees', 'island', 'median'].includes(kind)
}

/** Fill the first unused stretch of at least a metre. Blocks are stored in station order. */
export function nextBlock(blocks: Block[], length: number): Block | null {
  if (blocks.length >= maxBlocks) return null
  let edge = 0
  for (const { start, length: size } of [...blocks, { start: length, length: 0 }]) {
    const gap = cm(start - edge)
    if (gap >= 1) return { kind: 'parklet', start: edge, length: Math.min(gap, 6) }
    edge = cm(start + size)
  }
  return null
}

export const blockEnd = ({ start, length }: Block) => cm(start + length)

export function isTrafficLane(kind: ZoneKind) {
  return ['drive', 'bus', 'tram', 'turn', 'cycle', 'twoWay'].includes(kind)
}

/** Reserve a continuous passage through all zones, including planting and parking. */
export function crossing(profile: StreetProfile) {
  if (!profile.crosswalk || !profile.bands.some((b) => isTrafficLane(b.kind))) return null
  const center = cm(profile.length * 0.8)
  const length = cm(Math.min(profile.length * 0.28, 3))
  return { center, length, start: center - length / 2, end: center + length / 2 }
}

function reservation(profile: StreetProfile, utility: Utility) {
  return { center: profile.width * utility.fraction, radius: networks[utility.kind].radius + 0.4 }
}

function occupied(profile: StreetProfile, skip: number) {
  const { positions } = layoutStreetBands(profile.bands)
  return [
    ...profile.bands.flatMap((band, i) =>
      band.kind === 'trees' || band.blocks.some((b) => b.kind === 'trees')
        ? [{ center: positions[i].center, radius: 1 }]
        : [],
    ),
    ...profile.utilities.flatMap((item, i) => (i === skip ? [] : [reservation(profile, item)])),
  ]
}

export function locateUtility(profile: StreetProfile, kind: UtilityKind, skip = -1) {
  const x = findStreetSlot(profile.width, networks[kind].radius + 0.4, occupied(profile, skip))
  return x === null ? null : Number((x / profile.width).toFixed(6))
}

export function utilityWarnings(profile: StreetProfile, index: number) {
  const utility = profile.utilities[index]
  const gap = streetClearance(profile.width, reservation(profile, utility), occupied(profile, index))
  // Use the lowest intersecting surface above the pipe, even at a curb.
  const center = profile.width * utility.fraction
  const radius = networks[utility.kind].radius
  const positions = layoutStreetBands(profile.bands).positions
  const levels = positions.flatMap(({ start, end }, i) =>
    center + radius > start && center - radius < end ? [profile.bands[i].level] : [],
  )
  const cover = utility.depth + (levels.length ? Math.min(...levels) : 0) - radius
  return [
    ...(gap < -0.0002 ? [`Horizontal overlap of ${distance(-gap)}`] : []),
    ...(cover < 0.5 - 1e-8 ? ['Less than 0.5 m of cover'] : []),
  ]
}
