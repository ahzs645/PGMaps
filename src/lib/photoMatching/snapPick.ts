/**
 * Which corner or edge of a model a click means. A click on a roof corner is as likely to land just past it as on it,
 * and past it the ray goes on to whatever stands behind, metres away. So a click takes the corner beside it, and of two
 * the one on the nearer surface.
 *
 * Works on projected points alone: the caller draws the model and knows what hides what. Free of DOM access.
 */
type Vec3 = [number, number, number]
/** Pixels across and down, and metres from the eye along the view. */
export type OnScreen = { x: number; y: number; depth: number }
export type SnapSpot = OnScreen & { point: Vec3; corner: boolean; away: number }

/** Metres in depth within which two spots are on one surface. */
const SAME_SURFACE_M = 0.3
/** Spots tested against the model for one click: each test is a ray through the whole model. */
const MAX_TESTS = 40

/**
 * `edges` holds the model's creases and borders, two points (six numbers) each. The view must be one where a straight
 * edge's midpoint is drawn at the middle of its two ends (a parallel view).
 */
export function snapPoint(
  edges: ArrayLike<number>,
  project: (x: number, y: number, z: number) => OnScreen,
  click: { x: number; y: number },
  radius: number,
  visible: (spot: SnapSpot) => boolean,
): SnapSpot | null {
  const spots: SnapSpot[] = []
  const add = (point: Vec3, at: OnScreen, corner: boolean) => {
    const away = Math.hypot(at.x - click.x, at.y - click.y)
    if (away <= radius) spots.push({ ...at, point, corner, away })
  }
  for (let i = 0; i + 5 < edges.length; i += 6) {
    const a: Vec3 = [edges[i], edges[i + 1], edges[i + 2]]
    const b: Vec3 = [edges[i + 3], edges[i + 4], edges[i + 5]]
    const p = project(...a)
    const q = project(...b)
    if (
      Math.min(p.x, q.x) > click.x + radius ||
      Math.max(p.x, q.x) < click.x - radius ||
      Math.min(p.y, q.y) > click.y + radius ||
      Math.max(p.y, q.y) < click.y - radius
    )
      continue
    add(a, p, true)
    add(b, q, true)
    const [dx, dy] = [q.x - p.x, q.y - p.y]
    const long = dx * dx + dy * dy
    if (!long) continue
    const t = ((click.x - p.x) * dx + (click.y - p.y) * dy) / long
    if (t <= 0 || t >= 1) continue
    const between = (u: number, v: number) => u + (v - u) * t
    add(
      [between(a[0], b[0]), between(a[1], b[1]), between(a[2], b[2])],
      { x: between(p.x, q.x), y: between(p.y, q.y), depth: between(p.depth, q.depth) },
      false,
    )
  }
  let tests = MAX_TESTS
  const seen = new Map<SnapSpot, boolean>()
  const shows = (spot: SnapSpot) => {
    const known = seen.get(spot)
    if (known !== undefined) return known
    const shown = tests-- > 0 && visible(spot)
    seen.set(spot, shown)
    return shown
  }
  const front = [...spots].sort((a, b) => a.depth - b.depth).find(shows)
  if (!front) return null
  // Half the reach is what a corner is worth over an edge, and the front surface over one behind it.
  const cost = (spot: SnapSpot) =>
    spot.away + (spot.corner ? 0 : radius / 2) + (spot.depth > front.depth + SAME_SURFACE_M ? radius / 2 : 0)
  return spots.sort((a, b) => cost(a) - cost(b)).find(shows) ?? null
}
