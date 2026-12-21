/** Interpolate the same two triangles per cell used by terrainVertices. */
export function surfaceHeight(values: ArrayLike<number>, n: number, x: number, y: number) {
  const i = Math.max(0, Math.min(n - 2, Math.floor(x))),
    j = Math.max(0, Math.min(n - 2, Math.floor(y)))
  const u = Math.min(1, Math.max(0, x - i)),
    v = Math.min(1, Math.max(0, y - j)),
    k = j * n + i
  return (
    values[k] * (1 - Math.max(u, v)) +
    values[k + n + 1] * Math.min(u, v) +
    (u > v ? values[k + 1] : values[k + n]) * Math.abs(u - v)
  )
}
