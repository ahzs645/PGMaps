/** Ground-normalized metres, one isolated stem. East, north and vertical height above its base. */
export type Sample = [east: number, north: number, height: number]
interface Circle {
  x: number
  y: number
  r: number
}
export interface Section extends Circle {
  z: number
  inliers: number
  sectors: number
  spanDeg: number
  residualMm: number
}
export type Membership = 'Predicted stem' | 'Instance' | 'Crown footprint' | 'Matched scan'
export interface StemFit {
  membership: Membership
  nearBreast: number
  sections: Section[]
  dbh: number | null
  dbhReason: string
  lean: number | null
  bearing: number | null
  sweep: number | null
  curvature: number | null
  axisReason: string
}

const minPoints = 12
const tolerance = 0.015
const validRadius = (r: number) => r >= 0.03 && r <= 0.5
const distance = (a: Circle, b: Circle) => Math.hypot(a.x - b.x, a.y - b.y)
const residual = (c: Circle, p: Sample) => Math.abs(Math.hypot(p[0] - c.x, p[1] - c.y) - c.r)

// Solve the perpendicular bisectors in a local frame. Reject effectively collinear triples.
function through([x, y]: Sample, b: Sample, c: Sample): Circle | null {
  const u = b[0] - x,
    v = b[1] - y,
    s = c[0] - x,
    t = c[1] - y
  const det = 2 * (u * t - v * s)
  if (Math.abs(det) < 1e-6) return null
  const ab = u * u + v * v,
    ac = s * s + t * t
  const dx = (ab * t - ac * v) / det,
    dy = (ac * u - ab * s) / det
  const r = Math.hypot(dx, dy)
  return validRadius(r) ? { x: x + dx, y: y + dy, r } : null
}

// Gauss–Newton on radial distance. Centre the two derivatives to eliminate the radius.
function refine(points: Sample[], initial: Circle) {
  let { x, y, r } = initial
  for (let i = 0; i < 12; i++) {
    let n = 0,
      a = 0,
      b = 0,
      d = 0,
      aa = 0,
      ab = 0,
      bb = 0,
      ad = 0,
      bd = 0
    for (const [px, py] of points) {
      const length = Math.hypot(px - x, py - y)
      if (length < 1e-8) continue
      const u = (px - x) / length,
        v = (py - y) / length
      n++
      a += u
      b += v
      d += length
      aa += u * u
      ab += u * v
      bb += v * v
      ad += u * length
      bd += v * length
    }
    if (n < minPoints) return null
    aa -= (a * a) / n
    ab -= (a * b) / n
    bb -= (b * b) / n
    ad -= (a * d) / n
    bd -= (b * d) / n
    const det = aa * bb - ab * ab
    if (!(det > 1e-8)) return null
    const dx = (ad * bb - ab * bd) / det,
      dy = (aa * bd - ab * ad) / det
    x += dx
    y += dy
    r = (d - dx * a - dy * b) / n
    if (Math.hypot(dx, dy) < 1e-6) return validRadius(r) ? { x, y, r } : null
  }
  return null
}

function section(points: Sample[], z: number, width: number): Section | null {
  const slice = points.filter((p) => p[2] >= z - width / 2 && p[2] < z + width / 2)
  if (slice.length < minPoints) return null
  // Fixed seed and coordinate order make the result independent of file order.
  slice.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
  let state = 1729
  const draw = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return slice[Math.floor((state / 4294967296) * slice.length)]
  }
  let best: Circle | null = null,
    votes = 0,
    error = Infinity
  for (let i = 0; i < 384; i++) {
    const c = through(draw(), draw(), draw())
    if (!c) continue
    let count = 0,
      sum = 0
    const min = (c.r - tolerance) ** 2,
      max = (c.r + tolerance) ** 2
    for (const p of slice) {
      const d = (p[0] - c.x) ** 2 + (p[1] - c.y) ** 2
      if (d >= min && d <= max) {
        count++
        sum += Math.abs(Math.sqrt(d) - c.r)
      }
    }
    if (count > votes || (count === votes && sum < error)) {
      best = c
      votes = count
      error = sum
    }
  }
  if (!best || votes < minPoints) return null
  const c = refine(
    slice.filter((p) => residual(best, p) <= tolerance),
    best,
  )
  if (!c) return null
  const errors: number[] = [],
    angles: number[] = [],
    occupied = new Set<number>()
  for (const p of slice) {
    const e = residual(c, p)
    if (e > tolerance) continue
    errors.push(e)
    const angle = Math.atan2(p[1] - c.y, p[0] - c.x)
    angles.push(angle)
    occupied.add(Math.floor(((angle + 2 * Math.PI) * 8) / Math.PI) % 16)
  }
  // Require a majority from this stem. A large one-sided arc or two competing trunks
  // must not be promoted to a dimension simply because one circle can be drawn.
  if (errors.length < minPoints || errors.length <= slice.length / 2 || occupied.size < 9) return null
  // An arc shorter than a semicircle can straddle nine sector bins. Measure
  // the shortest enclosing arc as well, independent of the rotation of the scan.
  angles.sort((a, b) => a - b)
  let gap = angles[0] + 2 * Math.PI - angles[angles.length - 1]
  for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1])
  if (gap >= Math.PI - 1e-8) return null
  const spanDeg = 360 - (gap * 180) / Math.PI
  errors.sort((a, b) => a - b)
  const median = (errors[Math.floor((errors.length - 1) / 2)] + errors[Math.floor(errors.length / 2)]) / 2
  return median <= 0.008
    ? { ...c, z, inliers: errors.length, sectors: occupied.size, spanDeg, residualMm: median * 1000 }
    : null
}

// Fit x(z), y(z) with centred quadratics. Curvature at 3.5 m is |v × a| / |v|³.
function curvature(rows: Section[]) {
  const n = rows.length
  const mean = (f: (p: Section) => number) => rows.reduce((s, p) => s + f(p) / n, 0)
  const u = (p: Section) => p.z - 3.5,
    v = (p: Section) => u(p) ** 2
  const mu = mean(u),
    mv = mean(v)
  const a = mean((p) => (u(p) - mu) ** 2),
    b = mean((p) => (u(p) - mu) * (v(p) - mv)),
    c = mean((p) => (v(p) - mv) ** 2)
  const slopes = (k: 'x' | 'y') => {
    const ref = rows[0][k]
    const d = mean((p) => (p[k] - ref) * (u(p) - mu)),
      e = mean((p) => (p[k] - ref) * (v(p) - mv))
    const det = a * c - b * b
    return [(c * d - b * e) / det, (2 * (a * e - b * d)) / det]
  }
  const [vx, ax] = slopes('x'),
    [vy, ay] = slopes('y')
  return Math.hypot(ay, ax, vx * ay - vy * ax) / Math.hypot(vx, vy, 1) ** 3
}

const coherent = (a: Section, b: Section) =>
  distance(a, b) <= 0.6 * (b.z - a.z) && Math.abs(a.r - b.r) <= 0.015 + 0.025 * (b.z - a.z)
const compatible = (a: Section, b: Section) => distance(a, b) <= 0.02 && Math.abs(a.r - b.r) <= 0.01

/** Two section widths test sensitivity to sampling. Neither a crown centre nor its
 * height substitutes for a missing stem section. DBH and the lower axis qualify separately. */
export function fitStem(input: Sample[], membership: Membership): StemFit {
  const points = input.filter((p) => p[2] >= 0.9 && p[2] <= 6.1 && p.every(Number.isFinite))
  const nearBreast = points.filter((p) => p[2] >= 1.15 && p[2] <= 1.45).length
  const fit: StemFit = {
    membership,
    nearBreast,
    sections: [],
    dbh: null,
    lean: null,
    bearing: null,
    sweep: null,
    curvature: null,
    dbhReason: 'Need stable sections at 1.0, 1.3 and 1.5 m',
    axisReason: 'Need both endpoints and 9 of 11 stable sections from 1 to 6 m',
  }
  // A canopy footprint alone cannot associate a circle with an individual stem.
  if (membership === 'Crown footprint') {
    fit.dbhReason = fit.axisReason = 'Footprint returns have no individual stem assignment'
    return fit
  }
  if (nearBreast < minPoints) fit.dbhReason = 'Fewer than 12 returns near breast height'
  if (points.length < minPoints) return fit
  const levels = [1, 1.3, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6]
  for (const z of levels) {
    const thin = section(points, z, 0.1)
    if (!thin) continue
    const wide = section(points, z, 0.15)
    if (wide && compatible(thin, wide)) fit.sections.push(thin)
  }
  const [below, breast, above] = [1, 1.3, 1.5].map((z) => fit.sections.find((p) => p.z === z))
  if (below && breast && above) {
    const dx = breast.x - (0.4 * below.x + 0.6 * above.x),
      dy = breast.y - (0.4 * below.y + 0.6 * above.y)
    if (coherent(below, breast) && coherent(breast, above) && Math.hypot(dx, dy) <= 0.03) {
      fit.dbh = 200 * breast.r
      fit.dbhReason = 'Stable 1.3 m horizontal section and neighbours'
    } else fit.dbhReason = 'Inconsistent centres or radii near breast height'
  }
  const rows = fit.sections.filter((s) => s.z !== 1.3)
  const start = rows[0],
    end = rows[rows.length - 1]
  if (rows.length < 9 || start.z !== 1 || end.z !== 6) return fit
  if (rows.some((p, i) => i > 0 && (p.z - rows[i - 1].z > 1 || !coherent(rows[i - 1], p)))) {
    fit.axisReason = 'Gap or inconsistent centres or radii'
    return fit
  }
  const dx = end.x - start.x,
    dy = end.y - start.y
  fit.lean = (Math.atan2(Math.hypot(dx, dy), 5) * 180) / Math.PI
  // Direction of a near-vertical stem is ill-conditioned at centimetre scale.
  fit.bearing = Math.hypot(dx, dy) < 0.05 ? null : ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
  fit.sweep = Math.max(...sweepProfile(rows).map((p) => p[1]))
  fit.curvature = curvature(rows)
  fit.axisReason = 'Experimental lower stem, 1–6 m'
  return fit
}

/** Horizontal offset from the 1–6 m chord. Never interpolate a missing measurement. */
export function sweepProfile(rows: Section[]): [number, number][] {
  const start = rows[0],
    end = rows[rows.length - 1]
  if (!start || start.z !== 1 || end.z !== 6) return []
  return rows.map((p) => {
    const t = (p.z - 1) / 5
    return [p.z, 100 * Math.hypot(p.x - start.x - (end.x - start.x) * t, p.y - start.y - (end.y - start.y) * t)]
  })
}
