import type { Cloud, Coordinates } from '../cloud'

/** A box in the plot's own metres. Its sides follow the grid. */
export interface ClipBox {
  keep: 'inside' | 'outside'
  low: Coordinates
  high: Coordinates
}
/** The shortest side. */
export const THINNEST = 0.1
const AROUND = 5

const cm = (v: number) => Math.round(v * 100) / 100
const place = (values: number[]) => values.map(cm) as Coordinates

/** The whole plot, as far as a side can go. */
export const plotBox = ({ size, heightRange }: Pick<Cloud, 'size' | 'heightRange'>) => ({
  low: [0, 0, Math.floor(heightRange[0])] as Coordinates,
  high: [size, size, Math.max(Math.floor(heightRange[0]) + 1, Math.ceil(heightRange[1]))] as Coordinates,
})

/** Half the plot across, so that a new box cuts something, round the middle or round a return. */
export function startBox(cloud: Cloud, at?: Coordinates | null, keep: ClipBox['keep'] = 'inside'): ClipBox {
  const { low, high } = plotBox(cloud)
  const reach = at ? Math.min(AROUND, cloud.size / 4) : cloud.size / 4
  const middle = at ?? [cloud.size / 2, cloud.size / 2, 0]
  return {
    keep,
    low: place([Math.max(0, middle[0] - reach), Math.max(0, middle[1] - reach), low[2]]),
    high: place([Math.min(high[0], middle[0] + reach), Math.min(high[1], middle[1] + reach), high[2]]),
  }
}

/** Move one side and keep it in the plot and off the opposite one. */
export function moveSide(cloud: Cloud, box: ClipBox, axis: number, side: 'low' | 'high', value: number): ClipBox {
  const most = plotBox(cloud)
  const limits =
    side === 'low' ? [most.low[axis], box.high[axis] - THINNEST] : [box.low[axis] + THINNEST, most.high[axis]]
  const next = [...box[side]] as Coordinates
  next[axis] = cm(Math.min(limits[1], Math.max(limits[0], value)))
  return { ...box, [side]: next }
}

/**
 * The limits that a return is tested against. A side at the edge of the plot is open: the heights of a file that loads
 * in pieces are only known for the returns read first.
 */
export function openSides(cloud: Pick<Cloud, 'size' | 'heightRange'>, { low, high }: ClipBox) {
  const most = plotBox(cloud)
  return {
    low: low.map((v, i) => (v <= most.low[i] ? -Infinity : Math.fround(v))),
    high: high.map((v, i) => (v >= most.high[i] ? Infinity : Math.fround(v))),
  }
}

/** For a link: in or out, then the six limits. */
export const boxCode = ({ keep, low, high }: ClipBox) => [keep === 'inside' ? 'in' : 'out', ...low, ...high].join()

export function readBox(cloud: Cloud, code: string | null): ClipBox | null {
  const [keep, ...rest] = code?.split(',') ?? []
  if (!['in', 'out'].includes(keep) || rest.length !== 6 || rest.some((v) => !v.trim())) return null
  const v = rest.map(Number)
  const most = plotBox(cloud)
  for (let i = 0; i < 3; i++)
    // Written this way round, NaN fails as well.
    if (!(v[i] >= most.low[i] && v[i + 3] <= most.high[i] && v[i + 3] - v[i] >= THINNEST - 1e-6)) return null
  return { keep: keep === 'in' ? 'inside' : 'outside', low: place(v.slice(0, 3)), high: place(v.slice(3)) }
}
