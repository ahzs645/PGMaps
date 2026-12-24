/** World bearings start east, then NE, N, ... SE. Relative to the area-equivalent radius. */
export type CrownProfile = {
  reach: Float32Array
  /** Three rows of eight directional branch length factors, lower to upper crown. */
  branches: Float32Array
  /** A fourth row for the top tenth of the tree, when fitted; else the upper crown's carries on to the tip. */
  tip?: Float32Array
  samples: number
}

export function bearing(east: number, north: number) {
  return (Math.atan2(north, east) * 4) / Math.PI + 8
}

export function reachAt(reach: Float32Array, angle: number) {
  const i = Math.floor(angle)
  return reach[i & 7] * (1 - (angle - i)) + reach[(i + 1) & 7] * (angle - i)
}
