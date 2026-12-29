import { surfaceHeight } from '../geo/surfaceHeight'
import { crownFromRadii, fitBranches } from './crownProfile'
import type { Crown } from './forestScene'

export type CrownProposal = { x: number; y: number; bands: number } & (
  | { kind: 'top'; height: number; repeats: number }
  | { kind: 'column'; height: null; count: number }
)
export type ReviewOutline = { x: number; y: number; height: number | null; radii: number[] }
export type CrownDecision = { status: 'rejected' } | { status: 'accepted'; outline: ReviewOutline }
export type CrownDecisions = Record<string, CrownDecision>
export type ReviewSite = { proposals: CrownProposal[]; ground: Int16Array; points: Int16Array }

const integer = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
export function validProposal(p: CrownProposal, size: number) {
  return (
    !!p &&
    [p.x, p.y].every((v) => Number.isFinite(v) && Math.abs(v) < size / 2) &&
    (p.kind === 'top'
      ? Number.isFinite(p.height) &&
        p.height >= 8 &&
        p.height <= 75 &&
        integer(p.bands, 0, 4) &&
        integer(p.repeats, 0, 10)
      : p.kind === 'column' &&
        p.height === null &&
        integer(p.count, 8, Number.MAX_SAFE_INTEGER) &&
        integer(p.bands, 4, 6))
  )
}

export function proposalId(p: CrownProposal) {
  return [p.kind, p.x, p.y].join('/')
}

/** Reciprocal proximity across dates is useful for triage, never for copying decisions. */
export function reviewQueue(rows: CrownProposal[], other: CrownProposal[]) {
  function match(p: CrownProposal, pool: CrownProposal[]) {
    let distance = p.kind === 'top' ? 1.5 : 0.75
    let best: CrownProposal | undefined
    for (const q of pool) {
      if (q.kind !== p.kind) continue
      const d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < distance || (!best && d === distance)) {
        best = q
        distance = d
      }
    }
    return best
  }
  return rows
    .map((p) => {
      const q = match(p, other)
      const paired = q && match(q, rows) === p ? q : undefined
      const priority =
        !!paired && (p.kind === 'column' || (p.repeats >= 7 && paired.kind === 'top' && paired.repeats >= 7))
      return { proposal: p, paired, priority, id: proposalId(p) }
    })
    .sort(
      (a, b) =>
        Number(b.priority) - Number(a.priority) ||
        Math.hypot(a.proposal.x, a.proposal.y) - Math.hypot(b.proposal.x, b.proposal.y),
    )
}

/** Approximate initial boundary from the display sample, clipped below taller neighbours.
 * Sparse sectors use a conservative size prior until the reviewer edits the radii. */
export function suggestOutline(p: CrownProposal, points: Int16Array): ReviewOutline {
  const { x, y, height } = p
  const radius = height === null ? 1.5 : Math.min(4, height * 0.16)
  const sectors: number[][] = Array.from({ length: 8 }, () => [])
  if (height !== null)
    for (let i = 0; i < points.length; i += 4) {
      const h = points[i + 3] / 100
      if (h < Math.max(5, height * 0.55) || h > height + 1) continue
      const dx = points[i] / 100 - x,
        dy = points[i + 1] / 100 - y,
        d = Math.hypot(dx, dy)
      if (d <= radius) sectors[Math.round((Math.atan2(dy, dx) * 4) / Math.PI) & 7].push(d)
    }
  const radii = sectors.map((v) => {
    v.sort((a, b) => a - b)
    return Math.max(0.5, Math.round((v.length >= 4 ? v[Math.floor(0.85 * v.length)] : radius * 0.75) * 10) / 10)
  })
  return { x, y, height, radii }
}

function baseHeight(ground: Int16Array, x: number, y: number) {
  const n = Math.sqrt(ground.length)
  const u = x + (n - 1) / 2,
    v = y + (n - 1) / 2
  if (!Number.isInteger(n) || !(u >= 0 && v >= 0 && u < n - 1 && v < n - 1)) return NaN
  const k = Math.floor(v) * n + Math.floor(u)
  const [a, b, c, d] = [ground[k], ground[k + 1], ground[k + n], ground[k + n + 1]]
  if (Math.min(a, b, c, d) === -32768) return NaN
  return surfaceHeight(ground, n, u, v) / 100
}

/** Width is area equivalent. Preserve the eight reviewer-specified distances in world bearings. */
export function reviewedCrown(outline: ReviewOutline, ground: Int16Array): Crown | undefined {
  if (!outline) return
  const { x, y, height, radii } = outline
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    height === null ||
    !Number.isFinite(height) ||
    height <= 5 ||
    height > 75 ||
    !Array.isArray(radii) ||
    radii.length !== 8 ||
    !radii.every((d) => Number.isFinite(d) && d >= 0.5 && d <= 6)
  )
    return
  const base = baseHeight(ground, x, y)
  if (!Number.isFinite(base)) return
  return crownFromRadii(x, y, base, height, radii)
}

export function reviewConflict(tree: Crown, trees: Crown[]) {
  return trees.some(([x, y]) => Math.hypot(tree[0] - x, tree[1] - y) < 1)
}

/** A new stand owns its own branch profiles. Never mutate the cached survey or the point cloud. */
export function applyCrownReviews(scan: ReviewSite, baseline: Crown[], decisions: CrownDecisions) {
  const additions = new Map<string, Crown>()
  for (const p of scan.proposals) {
    const id = proposalId(p),
      choice = decisions[id]
    if (choice?.status !== 'accepted') continue
    const tree = reviewedCrown(choice.outline, scan.ground)
    if (tree && !reviewConflict(tree, baseline) && !reviewConflict(tree, [...additions.values()]))
      additions.set(id, tree)
  }
  if (!additions.size) return { trees: baseline, additions }
  const trees = baseline.map(
    ([x, y, z, h, w, profile]): Crown => [x, y, z, h, w, profile && { ...profile, branches: new Float32Array(24) }],
  )
  trees.push(...additions.values())
  const assignment = fitBranches(trees, scan.points, Math.sqrt(scan.ground.length) - 1, 'spatial')
  return { trees, additions, assignment }
}

/** Pick a shared heading with few foreground crowns between the camera and
 * the candidate. Estimate obstruction from the outline at three heights. */
export function reviewBearing(trees: Crown[], x: number, y: number, base: number, height: number, pitch: number) {
  let best = Infinity,
    heading = 0
  const rise = 1 / Math.tan((pitch * Math.PI) / 180)
  for (let angle = 0; angle < 360; angle += 15) {
    const east = Math.sin((angle * Math.PI) / 180),
      north = Math.cos((angle * Math.PI) / 180)
    let blocked = 0
    for (const [cx, cy, z, h, width] of trees) {
      const dx = x - cx,
        dy = y - cy,
        ahead = dx * east + dy * north
      if (ahead <= 0 || ahead > 60 || dx * dx + dy * dy < 1) continue
      const separation = Math.abs(dx * north - dy * east)
      const radius = width / 2 + 1.5
      if (separation > radius) continue
      const edge = z + h - base - ahead * rise
      for (const level of [0.2, 0.55, 0.9]) {
        if (edge > height * level) blocked += (radius - separation) / (ahead + 3)
      }
    }
    if (blocked < best) {
      best = blocked
      heading = angle
    }
  }
  return heading
}
