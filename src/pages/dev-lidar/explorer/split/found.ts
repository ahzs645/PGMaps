import { hasTrees, type Cloud } from '../cloud'
import { labelReturns, LOWEST, type Split } from './trees'

/** No field of a file can have this ID (`local/modelFields.ts`). */
export const FOUND = 'found-here'
export const FOUND_LABEL = 'Found here'

const dressed = new WeakMap<Split, WeakMap<Cloud, Cloud>>()
/** The same returns with the trees found here as one more model. The overview and pieces read on zoom get it alike. */
export function withTrees(cloud: Cloud, split: Split | null): Cloud {
  if (!split) return cloud
  const known = dressed.get(split) ?? new WeakMap<Cloud, Cloud>()
  dressed.set(split, known)
  const before = known.get(cloud)
  if (before) return before
  const { local, models } = cloud
  const next: Cloud = {
    ...cloud,
    // A cloud without trees has a stand-in with nothing assigned.
    models: [
      ...(hasTrees(cloud) ? models : []),
      { id: FOUND, label: FOUND_LABEL, instance: labelReturns(split, cloud.positions) },
    ],
    ...(local && { local: { ...local, segments: true } }),
  }
  known.set(cloud, next)
  return next
}

/** Where to look. Without a circle, the whole plot. Metres from the plot's corner. */
export interface Search {
  spot: { x: number; y: number; radius: number } | null
  /** See `SplitOptions`. */
  spacing: number
  minHeight: number
}
export const SEARCH: Search = { spot: null, spacing: 1, minHeight: 3 }
export const RADIUS = { least: 5, usual: 15, most: 40 }
export const SPACING = { least: 0.6, most: 3 }
export const MIN_HEIGHT = { least: LOWEST + 1, most: 20 }
/** A whole plot wider than this is split one spot at a time. */
export const WIDEST_PLOT = 200

export const searchCode = ({ spot, spacing, minHeight }: Search) =>
  '&trees=' +
  [...(spot ? [spot.x, spot.y, spot.radius] : ['all']), spacing, minHeight]
    .map((v) => (typeof v === 'number' ? +v.toFixed(2) : v))
    .join(',')

/** The search in a shared link, or null when it has none that fits this plot. */
export function readSearch(cloud: Pick<Cloud, 'size'>, hash: string): Search | null {
  const parts = new URLSearchParams(hash.slice(1, 2001)).get('trees')?.split(',')
  if (!parts) return null
  const whole = parts[0] === 'all'
  const numbers = (whole ? parts.slice(1) : parts).map((v) => (v.trim() ? Number(v) : NaN))
  if (numbers.length !== (whole ? 2 : 5)) return null
  const [spacing, minHeight] = numbers.slice(-2)
  const between = (v: number, least: number, most: number) => v >= least && v <= most
  if (!between(spacing, SPACING.least, SPACING.most) || !between(minHeight, MIN_HEIGHT.least, MIN_HEIGHT.most))
    return null
  if (whole) return cloud.size <= WIDEST_PLOT ? { spot: null, spacing, minHeight } : null
  const [x, y, radius] = numbers
  if (!between(x, 0, cloud.size) || !between(y, 0, cloud.size) || !between(radius, RADIUS.least, RADIUS.most))
    return null
  return { spot: { x, y, radius }, spacing, minHeight }
}
