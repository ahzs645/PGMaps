/** When a camera solved from paired points can be trusted. */

/**
 * The worst held-out pair a point-solved camera may have, in pixels of a frame `POINTS_REFERENCE_WIDTH` wide. The
 * photo-matching bench's held-out groups landed 2–9 px off at that width on right cameras (`docs/research/
 * landscape-photo-matching-2026-11-14.md`, stage 4), with 2 px of placing error per click (`controlPose.ts`). A pair
 * four times the worst of those is a mis-paired spot or a wrong camera, not a person's placing: refuse it, as
 * Smapshot refuses validation over its residual.
 */
export const POINTS_MAX_HELD_OUT_PX = 40
/** The frame width `POINTS_MAX_HELD_OUT_PX` is measured at: the bench's and the skyline reader's working width. */
export const POINTS_REFERENCE_WIDTH = 1050

/** The largest held-out pair a points camera may have, in the photo's own pixels. */
export function pointsHeldOutLimit(photoWidth?: number): number {
  return POINTS_MAX_HELD_OUT_PX * (photoWidth && photoWidth > 0 ? photoWidth / POINTS_REFERENCE_WIDTH : 1)
}

/**
 * A point solve that is probably mis-paired: rolled over, or moved far from where the photo says it was. The rule the
 * camera tools' `solveLooksWrong` shows.
 */
export function controlSolveSuspect(solve: {
  pose: { roll: number }
  shift: { east: number; north: number; up: number }
}): boolean {
  return (
    Math.abs(solve.pose.roll) > 30 ||
    Math.hypot(solve.shift.east, solve.shift.north) > 150 ||
    Math.abs(solve.shift.up) > 100
  )
}
