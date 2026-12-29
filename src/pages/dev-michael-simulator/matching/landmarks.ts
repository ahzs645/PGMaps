/** Match only points the reviewer placed in this shot. A named stop, cue or
 * approximate map feature cannot establish what a particular pixel shows. */
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import { orientFromLandmark, solveFromControls, type ControlSolveResult } from '@/lib/photoMatching/controlPose'
import { fieldOfView, type PhotoPose } from '@/lib/photoMatching/photoPose'
import { pairResiduals } from '@/lib/photoMatching/pairResiduals'
import { pairsInSolve, type PointPairs } from '@/lib/photoMatching/pointPairs'
import { pointsHeldOutLimit } from '../../dev-forestry/photoAcceptance'
import { controlSolveSuspect } from '../../dev-forestry/photoQueue'

type FramePairs = PointPairs & { mapNumbers?: ReadonlyMap<string, number> }

export type LandmarkFit =
  | { ok: false; reason: string }
  | {
      ok: true
      pose: PhotoPose
      solve: ControlSolveResult | null
      mode: 'point' | 'angles' | 'position'
      facts: string[]
      cautions: string[]
    }
const problem = (reason: string): LandmarkFit => ({ ok: false, reason })

/** Numbering is stable even for off points. Arrows always use the *current*
 * camera so manually moving it can also be checked against the marks. */
export function landmarkMarks(camera: PhotoPose, points: FramePairs, solve: ControlSolveResult | null = null) {
  return pairResiduals(points.pairs, points.off, solve, camera).map((row) => ({
    ...row,
    n: points.mapNumbers?.get(row.id) ?? row.n,
  }))
}

export function fitLandmarks(
  start: PhotoPose,
  points: FramePairs,
  refine: boolean,
  source: ElevationSource,
): LandmarkFit {
  const pairs = pairsInSolve(points)
  if (!pairs.length) return problem('Use at least one point in the frame map.')
  if (
    points.pairs.some(
      ({ pixel: [x, y], lng, lat, elevation }) =>
        !(
          x >= 0 &&
          y >= 0 &&
          x <= start.width &&
          y <= start.height &&
          Number.isFinite(elevation) &&
          Number.isFinite(source.elevationAt(lng, lat))
        ),
    )
  )
    return problem('A point lies outside this frame or the trip terrain.')
  if (pairs.some((p) => p.lat === start.lat && p.lng === start.lng))
    return problem('A point is at the camera itself. Place the camera where the shot was taken.')
  const first = pairs[0]
  if (
    pairs.length > 1 &&
    (pairs.every((p) => Math.hypot(p.pixel[0] - first.pixel[0], p.pixel[1] - first.pixel[1]) < 1) ||
      pairs.every((p) => p.lng === first.lng && p.lat === first.lat && p.elevation === first.elevation))
  )
    return problem('Pair distinct landmarks in different parts of the shot.')
  const cautions: string[] = []
  const facts: string[] = []
  const adjust = refine && pairs.length >= 3
  let pose: PhotoPose
  let solve: ControlSolveResult | null = null
  if (pairs.length === 1) {
    const angles = orientFromLandmark(start, first)
    if (!angles)
      return problem('This landmark cannot line up at the current position and lens. Check its map pin and height.')
    pose = { ...start, ...angles }
    facts.push('1 point · roll held')
    cautions.push(
      'One point can only suggest a direction with roll and lens held. Pair another well away from the first.',
    )
  } else {
    const hfov = fieldOfView(start.focalPx / Math.max(start.width, start.height), start.width, start.height).horizontal
    // The coarse DEM cannot resolve small changes in height. Keep height and
    // lens fixed. With three or more points the user can opt into the shared
    // solver's ±25 m horizontal prior around their chosen camera position.
    const fixed = { mode: 'fixed' } as const
    solve = solveFromControls({
      start: { ...start, hfov },
      pairs,
      unknowns: adjust ? { up: fixed } : { east: fixed, north: fixed, up: fixed },
    })
    if (!solve) return problem('The point pairs do not constrain this camera.')
    pose = solve.pose
    if (
      !Number.isFinite(solve.rmsPx) ||
      !(Math.abs(pose.pitch) <= 90 && Math.abs(pose.roll) <= 90) ||
      controlSolveSuspect(solve)
    )
      return problem(
        'The solution turns the camera over or moves it too far. Check the points, camera position and lens.',
      )
    const ground = source.elevationAt(pose.lng, pose.lat)
    if (!(pose.altitudeMeters > ground))
      return problem('The fit puts the camera below the terrain. Hold its position or raise the eye height.')
    facts.push(pairs.length + ' points', solve.rmsPx.toFixed(1) + ' px RMS')
    const held = solve.pairs.flatMap((p) => (p.heldOutPx === null ? [] : [p.heldOutPx]))
    const worst = Math.max(...held)
    if (held.length) {
      if (!(worst <= pointsHeldOutLimit(start.width)))
        return problem('A point misses when left out of the fit. Recheck the pairs and the camera position.')
      facts.push(worst.toFixed(1) + ' px worst left out')
    } else cautions.push('Add a third point to check the fit by leaving each point out in turn.')
    if (adjust) facts.push(Math.round(Math.hypot(solve.shift.east, solve.shift.north)) + ' m shift')
  }
  const checks: number[] = []
  for (const mark of landmarkMarks(pose, points, solve)) {
    const miss = mark.residualPx ?? Infinity
    if (!(miss <= pointsHeldOutLimit(start.width)))
      return problem(
        (mark.on ? 'Point ' : 'Check point ') +
          mark.n +
          ' misses the frame mark by ' +
          (Number.isFinite(miss) ? Math.round(miss) + ' px.' : 'too much.') +
          ' Check the map pin and camera.',
      )
    if (!mark.on) checks.push(miss)
  }
  if (checks.length) facts.push(Math.max(...checks).toFixed(1) + ' px worst check')
  else cautions.push('No independent point was reserved to check this estimate.')
  return { ok: true, pose, solve, mode: pairs.length === 1 ? 'point' : adjust ? 'position' : 'angles', facts, cautions }
}
