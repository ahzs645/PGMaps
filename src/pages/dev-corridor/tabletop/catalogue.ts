import { slopePercent } from '@pgmaps/geo-toolkit/analysis/grid'

/** Each plate has its own extent and physical scale. No model or geometry is fetched from the reference. */
export const mines = {
  gibraltar: { name: 'Gibraltar', product: 'Copper · Cariboo', scale: 9000, feature: 'gibraltar' },
  highland: {
    name: 'Highland Valley Copper',
    product: 'Copper · Thompson–Nicola',
    scale: 14000,
    feature: 'highland-valley-copper',
  },
  fording: { name: 'Fording River', product: 'Coal · East Kootenay', scale: 7000, feature: 'fording-river' },
  milligan: { name: 'Mount Milligan', product: 'Copper · Northern Interior', scale: 7000, feature: 'mount-milligan' },
  willow: { name: 'Willow Creek', product: 'Coal · Peace River', scale: 6000, feature: 'willow-creek' },
} as const
export const city = {
  downtown: { name: 'Downtown', product: 'Prince George · Civic centre', scale: 1600 },
  tower: { name: 'Transmission tower', product: 'Prince George · T–002', scale: 80 },
  span: { name: 'Transmission span', product: 'Prince George · T–002 to T–003', scale: 850 },
} as const
export const models = { ...mines, ...city }
export type Mine = keyof typeof mines
export type Model = keyof typeof models
export const ids = Object.keys(models) as Model[]
export const isMine = (id: Model): id is Mine => Object.hasOwn(mines, id)
export const modelId = (name: string | null): Model => ids.find((id) => id === name) ?? 'gibraltar'
export const extent = (grid: Grid) => ({ east: (grid.columns - 1) * grid.step, south: (grid.rows - 1) * grid.step })
export const scaleText = (id: Model) => '1:' + models[id].scale.toLocaleString('en-CA')

export interface Grid {
  site: Mine
  epsg: number
  west: number
  north: number
  centre: [number, number]
  rows: number
  columns: number
  step: number
  /** Absent for the federal mosaic, where the year differs by source. */
  survey: number | null
  tiles: string[]
  supported: number
  total: number
  /** Decimetres, from the north-west node across each row. */
  dm: (number | null)[]
}

export function checkedGrid(id: Mine, grid: Grid) {
  const { rows, columns, dm, step, site, supported, total, tiles, centre } = grid
  if (
    id !== site ||
    ![rows, columns, step, supported, total].every((n) => Number.isInteger(n) && n > 0) ||
    supported > total ||
    rows < 2 ||
    columns < 2 ||
    rows * columns > 200_000 ||
    dm.length !== rows * columns ||
    !tiles.length ||
    !centre.every(Number.isFinite) ||
    !dm.every((n) => n === null || (Number.isInteger(n) && n > 0 && n < 35_000))
  ) {
    throw new Error('This model needs a matching elevation grid. Reload the page to get the latest files.')
  }
  let low = Infinity,
    high = -Infinity,
    missing = 0
  for (const h of dm) {
    if (h === null) missing++
    else {
      low = Math.min(low, h / 10)
      high = Math.max(high, h / 10)
    }
  }
  if (!(low < high) || missing > dm.length * 0.15) throw new Error('Too few usable elevations in this grid.')
  const percent = slopePercent(
    Float64Array.from(dm, (n) => (n === null ? NaN : n / 10)),
    { width: columns, height: rows, cell: step },
  )
  // Horn uses the eight neighbours, so also mask the centre explicitly.
  const slopes = Float32Array.from(percent, (n, i) => (dm[i] === null ? NaN : (Math.atan(n / 100) * 180) / Math.PI))
  return { ...grid, low, high, missing, slopes }
}
export type Ground = ReturnType<typeof checkedGrid>

export type NodeXY = [column: number, row: number]

export { sampleAt, transect, type Profile } from './measures'

/** Keep the model continuous for display, with unsupported patches separately coloured.
 * Only this view receives gap infill. No lookup, profile or limit uses these values. */
export function displayGrid({ rows, columns, dm }: Ground) {
  const heights = Float32Array.from(dm, (n) => (n === null ? NaN : n / 10))
  let remaining = dm.flatMap((v, i) => (v === null ? [i] : []))
  while (remaining.length) {
    const deferred: number[] = [],
      front: [number, number][] = []
    for (const i of remaining) {
      const x = i % columns,
        y = Math.floor(i / columns)
      let sum = 0,
        count = 0
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < columns - 1 ? i + 1 : -1,
        y > 0 ? i - columns : -1,
        y < rows - 1 ? i + columns : -1,
      ]) {
        if (Number.isFinite(heights[j])) {
          sum += heights[j]
          count++
        }
      }
      if (count) front.push([i, sum / count])
      else deferred.push(i)
    }
    if (!front.length) throw new Error('This grid has no supported neighbours.')
    for (const [i, h] of front) heights[i] = h
    remaining = deferred
  }
  return heights
}
