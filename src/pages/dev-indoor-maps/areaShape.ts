/** Lines and the areas they cross. Plain numbers in any flat measure. No DOM. */
export type XZ = [number, number]
type Point = readonly number[]

export function isInside([x, z]: Point, ring: readonly Point[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]
    const [bx, bz] = ring[j]
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside
  }
  return inside
}

/** The length of a line's parts inside a ring, wherever its ends are. A lone point inside counts as a sliver. */
export function insideMetres(points: readonly Point[], ring: readonly Point[]) {
  if (points.length === 1) return isInside(points[0], ring) ? Number.EPSILON : 0
  let metres = 0
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
    const cuts = [0, 1]
    ring.forEach((c, j) => {
      const d = ring[(j + 1) % ring.length]
      const [ex, ez] = [d[0] - c[0], d[1] - c[1]]
      const across = dx * ez - dz * ex
      if (!across) return
      const t = ((c[0] - a[0]) * ez - (c[1] - a[1]) * ex) / across
      const s = ((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / across
      if (t > 0 && t < 1 && s >= 0 && s <= 1) cuts.push(t)
    })
    cuts.sort((p, q) => p - q)
    const length = Math.hypot(dx, dz)
    // A lift goes straight up: its two ends are one place.
    if (!length) metres += isInside(a, ring) ? Number.EPSILON : 0
    for (let k = 1; k < cuts.length; k++) {
      const t = (cuts[k - 1] + cuts[k]) / 2
      if (cuts[k] > cuts[k - 1] && isInside([a[0] + t * dx, a[1] + t * dz], ring))
        metres += (cuts[k] - cuts[k - 1]) * length
    }
  }
  return metres
}
