/**
 * The grids and point clouds a page hands over (`carried.ts`), cut to the view when asked, thinned to fit a file, and
 * packed. DOM free: `collect.ts` reads the map, this reads the data.
 */
import { CANOPY_HEIGHT_CLASSES, SLOPE_CLASSES } from '@/lib/forestry/blockSheet/styles'
import type { RasterStyle } from '@/lib/rasterSources/types'
import type { CarriedCloud, CarriedGrid, Corners, GridCut } from './carried'
import type { Box, SavedCloud, SavedGrid } from './model'
import { packCloud } from './viewer/clouds.js'
import { frameOf, packCells } from './viewer/grids.js'

/** Most cells of one grid and of all of them, and the longest side a graphics card is sure to draw. */
const MOST_CELLS = 4_200_000
const MOST_CELLS_IN_ALL = 20_000_000
const LONGEST_SIDE = 4096
/** Most returns in one file: about 6 MB of it. */
const MOST_RETURNS = 1_000_000

export interface DataRun {
  /** Keep only what lies in this box. */
  view: Box | null
  note: (text: string) => void
  progress: (text: string) => void
  /** Throws when the person has cancelled. */
  check: () => void
}
/** The packed bytes of every grid and cloud, one after another; each says where its own begin. */
export interface PackedData {
  parts: Uint8Array[]
  length: number
}
const keep = (into: PackedData, bytes: Uint8Array) => {
  const at = into.length
  into.parts.push(bytes)
  into.length += bytes.length
  return at
}
export function joined({ parts, length }: PackedData): Uint8Array {
  const out = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

const count = (value: number) => value.toLocaleString('en-CA')
const metres = (value: number) => `${value.toLocaleString('en-CA', { maximumFractionDigits: 2 })} m`

/** Which cells to keep: those in `view`, one of every few each way when there are more than `most`. */
export function cutGrid(
  grid: Pick<CarriedGrid, 'width' | 'height' | 'corners'>,
  view: Box | null,
  most: number,
): GridCut | null {
  let [left, top, right, bottom] = [0, 0, grid.width, grid.height]
  if (view) {
    const frame = frameOf(grid.corners)
    const [west, south, east, north] = view
    const at = [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ].map(([lng, lat]) => frame.at(lng, lat))
    left = Math.max(0, Math.floor(Math.min(...at.map(([u]) => u)) * grid.width))
    right = Math.min(grid.width, Math.ceil(Math.max(...at.map(([u]) => u)) * grid.width))
    top = Math.max(0, Math.floor(Math.min(...at.map(([, v]) => v)) * grid.height))
    bottom = Math.min(grid.height, Math.ceil(Math.max(...at.map(([, v]) => v)) * grid.height))
    if (right <= left || bottom <= top) return null
  }
  const [wide, high] = [right - left, bottom - top]
  const every = Math.max(1, Math.ceil(Math.sqrt((wide * high) / most)), Math.ceil(Math.max(wide, high) / LONGEST_SIDE))
  return {
    left,
    top,
    width: Math.max(1, Math.floor(wide / every)),
    height: Math.max(1, Math.floor(high / every)),
    every,
  }
}

/** Where a cut lies: its corners, and its bounds in the grid's own coordinates. */
export function placeCut(grid: Pick<CarriedGrid, 'width' | 'height' | 'corners' | 'native'>, cut: GridCut) {
  const frame = frameOf(grid.corners)
  const u0 = cut.left / grid.width
  const v0 = cut.top / grid.height
  const u1 = Math.min(1, (cut.left + cut.width * cut.every) / grid.width)
  const v1 = Math.min(1, (cut.top + cut.height * cut.every) / grid.height)
  const whole = u0 === 0 && v0 === 0 && u1 === 1 && v1 === 1
  const corners: Corners = whole
    ? grid.corners
    : [frame.place(u0, v0), frame.place(u1, v0), frame.place(u1, v1), frame.place(u0, v1)]
  if (!grid.native) return { corners }
  const [west, south, east, north] = grid.native.bounds
  const [x, y] = [east - west, north - south]
  return {
    corners,
    native: {
      epsg: grid.native.epsg,
      bounds: [west + u0 * x, north - v1 * y, west + u1 * x, north - v0 * y],
    },
  }
}

const SMOOTH = ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725']
/** From bare ground to tall forest, as the canopy comparison sheets colour it. */
const CANOPY = [
  '#efe9d8',
  '#bed17c',
  '#96c46c',
  '#6fae5d',
  '#4c964f',
  '#348052',
  '#216649',
  '#19513e',
  '#113d36',
  '#0a282e',
]

/** Other colours for a grid: smooth, and the block map sheet's classes where they are made for what it measures. */
export function otherStyles(
  { quantity, unit, style }: Pick<CarriedGrid, 'quantity' | 'unit' | 'style'>,
  minimum: number,
  maximum: number,
): { label: string; style: RasterStyle }[] {
  if (style.kind === 'categories') return []
  const found: { label: string; style: RasterStyle }[] = []
  if (quantity === 'height' && unit === 'm') {
    const max = Math.max(5, Math.min(50, Math.ceil(maximum / 5) * 5))
    found.push({ label: 'Smooth green', style: { kind: 'ramp', min: Math.min(0, minimum), max, colors: CANOPY } })
    found.push({
      label: 'Block map sheet, 5 m classes',
      style: { kind: 'classes', classes: [...CANOPY_HEIGHT_CLASSES] },
    })
  }
  if (quantity === 'slope' && unit === '%')
    found.push({ label: 'Block map sheet classes', style: { kind: 'classes', classes: [...SLOPE_CLASSES] } })
  if (style.kind !== 'ramp' && maximum > minimum)
    found.push({ label: 'Smooth', style: { kind: 'ramp', min: minimum, max: maximum, colors: SMOOTH } })
  return found.filter((one) => JSON.stringify(one.style) !== JSON.stringify(style))
}

export async function collectGrids(
  grids: readonly (CarriedGrid & { group: string; name: string })[],
  into: PackedData,
  { view, note, progress, check }: DataRun,
): Promise<SavedGrid[]> {
  const saved: SavedGrid[] = []
  /** Names of the grids thinned alike, so ten of them make one note. */
  const thinned = new Map<string, string[]>()
  const most = Math.min(MOST_CELLS, MOST_CELLS_IN_ALL / Math.max(1, grids.length))
  for (const grid of grids) {
    check()
    const { name } = grid
    const cut = cutGrid(grid, view, most)
    if (!cut) {
      note(`“${name}” has no cells in this view.`)
      continue
    }
    progress(`Reading “${name}”`)
    try {
      const { values, noData = null, cut: done } = await grid.read(cut)
      check()
      const { left, top, width, height, every } = cut
      let cells = values
      if (!done && (every > 1 || width !== grid.width || height !== grid.height)) {
        const own = new Float64Array(width * height)
        // One real cell of each block, from its middle: an average would be a height nobody measured.
        const middle = Math.floor(every / 2)
        for (let row = 0; row < height; row++)
          for (let col = 0; col < width; col++)
            own[row * width + col] = values[(top + row * every + middle) * grid.width + left + col * every + middle]
        cells = own
      }
      const packed = packCells(cells, width, height, noData)
      if (!packed) {
        note(`“${name}” has no cells in this view.`)
        continue
      }
      if (every > 1) {
        const how = `one cell of every ${every} each way, ${metres(grid.cell[0] * every)} apart`
        thinned.set(how, [...(thinned.get(how) ?? []), `“${name}”`])
      }
      const { bytes, ...scale } = packed
      saved.push({
        id: grid.id,
        group: grid.group,
        label: name,
        ...(grid.detail ? { detail: grid.detail } : {}),
        quantity: grid.quantity ?? '',
        unit: grid.unit ?? '',
        ...placeCut(grid, cut),
        cell: [grid.cell[0] * every, grid.cell[1] * every],
        style: grid.style,
        styles: otherStyles(grid, packed.minimum, packed.maximum),
        width,
        height,
        ...scale,
        at: keep(into, bytes),
        bytes: bytes.length,
      })
    } catch (reason) {
      check()
      note(`“${name}” could not be read (${reason instanceof Error ? reason.message : String(reason)}).`)
    }
  }
  for (const [how, names] of thinned) {
    const listed = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names
    const who = listed.length > 1 ? `${listed.slice(0, -1).join(', ')} and ${listed.at(-1)}` : listed[0]
    note(`${who} ${names.length > 1 ? 'keep' : 'keeps'} ${how}. Save a smaller view to keep them all.`)
  }
  return saved
}

/** The lowest and highest of a column, leaving out the odd strays at either end. */
function usualRange(values: ArrayLike<number>): [number, number] {
  const every = Math.max(1, Math.floor(values.length / 20_000))
  const some = Float64Array.from({ length: Math.ceil(values.length / every) }, (_, i) => values[i * every]).sort()
  return [some[Math.floor(some.length * 0.02)], some[Math.min(some.length - 1, Math.floor(some.length * 0.98))]]
}

export async function collectClouds(
  clouds: readonly (CarriedCloud & { group: string; name: string })[],
  into: PackedData,
  { view, note, progress, check }: DataRun,
): Promise<SavedCloud[]> {
  const saved: SavedCloud[] = []
  const most = Math.floor(MOST_RETURNS / Math.max(1, clouds.length))
  for (const cloud of clouds) {
    check()
    const { name } = cloud
    progress(`Reading “${name}”`)
    try {
      const all = await cloud.read()
      check()
      const inside: number[] = []
      for (let i = 0; i < all.lng.length; i++) {
        const [lng, lat] = [all.lng[i], all.lat[i]]
        if (!Number.isFinite(lng) || !Number.isFinite(lat) || !Number.isFinite(all.z[i])) continue
        if (view && (lng < view[0] || lng > view[2] || lat < view[1] || lat > view[3])) continue
        inside.push(i)
      }
      if (!inside.length) {
        note(`“${name}” has no returns in this view.`)
        continue
      }
      const kept = Math.min(inside.length, most)
      const from = Uint32Array.from({ length: kept }, (_, i) => inside[Math.floor((i * inside.length) / kept)])
      if (kept < inside.length)
        note(
          `“${name}” keeps ${count(kept)} of the ${count(inside.length)} returns loaded here, spread evenly. Save a smaller view to keep more.`,
        )
      const pick = (column: ArrayLike<number>) => Float64Array.from(from, (i) => column[i])
      let strength: Uint8Array | null = null
      if (all.strength) {
        const own = pick(all.strength)
        const [low, high] = usualRange(own)
        if (high > low)
          strength = Uint8Array.from(own, (value) => Math.max(0, Math.min(255, ((value - low) / (high - low)) * 255)))
      }
      const kind = all.kind ? Uint8Array.from(from, (i) => all.kind![i]) : null
      const rgb = all.rgb ? new Uint8Array(kept * 3) : null
      if (rgb) for (let i = 0; i < kept; i++) for (let n = 0; n < 3; n++) rgb[i * 3 + n] = all.rgb![from[i] * 3 + n]
      const z = pick(all.z)
      const { bytes, box } = packCloud({ lng: pick(all.lng), lat: pick(all.lat), z, kind, strength, rgb })
      const has = [kind && 'kind', strength && 'strength', rgb && 'rgb'].filter(Boolean) as SavedCloud['has']
      const colouring = cloud.colouring ?? 'z'
      saved.push({
        id: cloud.id,
        group: cloud.group,
        label: name,
        ...(cloud.detail ? { detail: cloud.detail } : {}),
        ...(cloud.rgbLabel ? { rgbLabel: cloud.rgbLabel } : {}),
        count: kept,
        base: cloud.base,
        box,
        usual: usualRange(z),
        has,
        colouring: colouring === 'z' || has.includes(colouring) ? colouring : 'z',
        size: cloud.pointSize ?? 2,
        hidden: [...(cloud.hidden ?? [])],
        at: keep(into, bytes),
        bytes: bytes.length,
      })
    } catch (reason) {
      check()
      note(`“${name}” could not be read (${reason instanceof Error ? reason.message : String(reason)}).`)
    }
  }
  return saved
}
