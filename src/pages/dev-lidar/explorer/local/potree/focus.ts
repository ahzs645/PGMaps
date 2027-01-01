import type { PotreeOptions, Root } from './header'

/** Keep the column centred at the pick even at plot edges. All four sides
 * use the same absolute XY frame as the node bounds and source returns. */
export function focusBox(root: Root, options: PotreeOptions) {
  const f = options.focus
  if (f === undefined) return
  if (
    !f ||
    (f.width !== 5 && f.width !== 10) ||
    !Number.isInteger(f.id) ||
    f.id < 0 ||
    f.id > 0xffffffff ||
    !Number.isFinite(f.x) ||
    !Number.isFinite(f.y) ||
    !Number.isFinite(f.originZ) ||
    Math.abs(f.originZ) > 100000 ||
    (options.normalized && f.originZ !== 0)
  )
    throw Error('Invalid Potree focus. Select a return in the overview.')

  const coordinates = options.normalized ? [f.x, f.y] : [f.x, f.y, f.originZ]
  for (const [axis, value] of coordinates.entries()) {
    const tolerance = root.scale[axis] + 1e-7
    if (value < root.min[axis] - tolerance || value > root.max[axis] + tolerance)
      throw Error('The selected return or its Z reference is outside this Potree source.')
  }
  const { rgbBits, rgbDivisor } = f
  if (
    ((rgbBits !== undefined || rgbDivisor !== undefined) && !root.fields.has('rgb')) ||
    (rgbBits !== undefined && rgbBits !== 8 && rgbBits !== 16) ||
    (rgbDivisor !== undefined && ![1, 256, 257].includes(rgbDivisor)) ||
    (rgbDivisor !== undefined && rgbBits !== undefined && (rgbDivisor === 1) !== (rgbBits === 8))
  )
    throw Error('Invalid Potree overview colour conversion.')
  const half = f.width / 2
  return { ...f, west: f.x - half, south: f.y - half, east: f.x + half, north: f.y + half }
}

export type FocusBox = NonNullable<ReturnType<typeof focusBox>>

/** Octree faces can differ from the quantized point by one coordinate
 * increment. Include both neighbours here and apply the exact crop later. */
export function intersectsColumn(root: Root, bounds: Pick<Root, 'min' | 'max'>, box: FocusBox) {
  const dx = root.scale[0] + 1e-7
  const dy = root.scale[1] + 1e-7
  return (
    bounds.max[0] + dx >= box.west &&
    bounds.min[0] - dx < box.east &&
    bounds.max[1] + dy >= box.south &&
    bounds.min[1] - dy < box.north
  )
}
