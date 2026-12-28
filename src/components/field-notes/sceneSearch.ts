/** Use the same readers, full-circle search and ambiguity policy as Visual Quality.
 * This computes a suggestion only. The person reviewing the photo chooses whether to keep it. */
import { horizontalFovFromVertical, verticalFovFromHorizontal } from '@/pages/dev-forestry/exifPose'
import {
  fitSkyline,
  readPhotoSkyline,
  believableSkyline,
  SKYLINE_READERS,
  terrainProfile,
} from '@/pages/dev-forestry/skylineFit'
import {
  searchOrientation,
  LENS_STEP_DEGREES,
  FINE_MARGIN_DEGREES,
  frameHalfDiagonal,
  horizonSlice,
  searchRank,
  MIN_SKYLINE_COLUMNS,
  RUNNER_UP_MIN_DEGREES,
  type WideSearchResult,
} from '@/pages/dev-forestry/wideOrientation'
import { correctedSkyline, maxRadial } from '@/lib/fieldNotes/lens'
import type { Match, Suggestion } from './matchTypes'
import { heightAt, rad, toGround } from '@/lib/fieldNotes/alignment'

export function candidate(results: WideSearchResult[]): Suggestion {
  const best = results.sort((a, b) => searchRank(b) - searchRank(a))[0]
  if (!best) throw Error('No usable horizon. Check the viewpoint, lens and terrain coverage.')
  if (
    best.ambiguous ||
    results.some(
      (other) =>
        other.fit.trustworthy &&
        searchRank(best) - searchRank(other) <= best.fit.agreeing * 0.1 &&
        Math.abs(((best.bearing - other.bearing + 540) % 360) - 180) >= RUNNER_UP_MIN_DEGREES,
    )
  )
    throw Error('Several headings fit this skyline. Align manually using landmarks.')
  if (!best.trustworthy || best.fit.agreeing < MIN_SKYLINE_COLUMNS)
    throw Error('Weak skyline match. Check the camera location and adjust manually.')
  const { bearing, pitch, roll, fit } = best
  return { bearing, pitch, roll, agreement: fit.agreement, columns: fit.agreeing }
}

export const searchScene: Match = async (
  { scene, pixels, fov, calibrate, radial = 0, radius: distance },
  signal,
  progress,
) => {
  if (!Number.isFinite(radial) || Math.abs(radial) > maxRadial) throw Error('Choose a radial correction within 8%.')
  const checkpoint = async (fraction: number) => {
    progress(fraction)
    await new Promise<void>((resolve) => setTimeout(resolve, 8))
    if (signal.aborted) throw Error('Cancelled')
  }
  const { width, height } = pixels
  const lines = SKYLINE_READERS.map((reader) => readPhotoSkyline(pixels, reader)).filter(
    (line, index, all) =>
      line.filter(Boolean).length >= MIN_SKYLINE_COLUMNS &&
      believableSkyline(pixels, line) &&
      !all
        .slice(0, index)
        .some(
          (other) => other.length === line.length && line.every((p, i) => p?.x === other[i]?.x && p?.y === other[i]?.y),
        ),
  )
  if (!lines.length) throw Error('No clear sky above a ridge. Use manual alignment.')
  const [x, y, z] = scene.camera.position,
    t = scene.terrain
  if (!(heightAt(t, x, y) < z)) throw Error('The viewpoint must be above known terrain.')
  const [lng, lat] = toGround(scene, x, y)
  const pose = {
    width,
    height,
    lng,
    lat,
    altitudeMeters: z,
    bearing: 0,
    pitch: 0,
    roll: 0,
    focalPx: height / (2 * Math.tan((fov * rad) / 2)),
    k1: 0,
    k2: 0,
  }
  function horizonAt(east: number, north: number, alt: number) {
    const [u, v] = toGround(scene, east, north)
    const scale = 111320 * Math.cos(v * rad)
    return terrainProfile(
      { lng: u, lat: v, altitudeMeters: alt },
      { elevationAt: (a, b) => heightAt(t, east + (a - u) * scale, north + (b - v) * 110574) },
      { from: 0, to: 359.9, maxDistanceMeters: Math.min(100000, t.spacing * Math.hypot(t.rows, t.columns)) },
    )
  }
  const profile = horizonAt(x, y, z)
  if (!profile.some((p) => p.distanceMeters >= 1000))
    throw Error('Matching needs distant ridges at least 1 km away. Load wider terrain or adjust manually.')
  const hfov = horizontalFovFromVertical(fov, width, height)
  if (calibrate && (hfov < 4 || hfov > 146)) throw Error('Use a lens angle between 4 and 146 degrees across.')
  // Include the supplied lens even for narrow telephoto views.
  const radius = Math.min(2 * LENS_STEP_DEGREES, hfov * 0.1, hfov - 3, 150 - hfov)
  const span = radius > LENS_STEP_DEGREES && radius <= 1.5 * LENS_STEP_DEGREES ? LENS_STEP_DEGREES : radius
  const range = [hfov - span, hfov + span] as const
  const alsoCheckSeed = calibrate && span <= LENS_STEP_DEGREES / 2
  const results: WideSearchResult[] = []
  const sources = new Map<WideSearchResult, (typeof lines)[number]>()
  const firstShare = calibrate ? (distance ? 0.26 : 0.54) : 1
  for (const [i, raw] of lines.entries()) {
    await checkpoint((firstShare * i) / lines.length)
    const skyline = correctedSkyline(raw, width, height, radial)
    const sweep = {
      pose,
      profile,
      skyline,
      headingSpan: 180,
      pitchRange: [-55, 35] as const,
      cancelled: () => signal.aborted,
    }
    for (const hfovRange of alsoCheckSeed ? [range, undefined] : [calibrate ? range : undefined]) {
      const result = searchOrientation({ ...sweep, hfovRange })
      if (result) {
        sources.set(result, raw)
        results.push(result)
      }
    }
  }
  if (!calibrate || !results.length) return candidate(results)
  // The wider search can recover from a weak seed. A move outside the
  // local ring has to pass an independent full-circle check below.
  const seed = results.sort((a, b) => searchRank(b) - searchRank(a))[0]
  if (!distance) candidate(results)
  const raw = sources.get(seed)!
  const line = correctedSkyline(raw, width, height, radial)
  const split = (points: typeof line, odd: number) => points.map((p, i) => (i % 2 === odd ? p : null))
  const training = split(line, 1)
  const fixed = { bearingRange: 0, pitchRange: 0 }
  function score(hit: WideSearchResult, sky: typeof line, horizon: typeof profile) {
    const horizontal = hit.hfov ?? hfov
    const lens = verticalFovFromHorizontal(horizontal, width, height)
    const oriented = {
      ...pose,
      bearing: hit.bearing,
      pitch: hit.pitch,
      roll: hit.roll,
      focalPx: width / (2 * Math.tan((horizontal * rad) / 2)),
    }
    const slice = horizonSlice(horizon, hit.bearing, frameHalfDiagonal(oriented) + FINE_MARGIN_DEGREES)
    const test = fitSkyline(oriented, slice, split(sky, 0), fixed)
    const train = fitSkyline(oriented, slice, split(sky, 1), fixed)
    const fit = fitSkyline(oriented, slice, sky, fixed)
    if (!test || !train || !fit || lens < 1 || lens > 175) return
    return { test, train, hit: { ...hit, fit, trustworthy: fit.trustworthy && !hit.ambiguous }, lens }
  }
  const original = score(seed, line, profile)
  if (!original) throw Error('Too little skyline to check the camera. Align manually.')
  const eyeHeight = z - heightAt(t, x, y)
  const local = Math.min(80, Math.max(15, t.spacing * 0.5))
  const rings = distance === 1000 ? [local, 250, 500, 750, 1000] : distance === 250 ? [local, 125, 250] : [local]
  type Choice = NonNullable<ReturnType<typeof score>> & {
    eye?: Suggestion['eye']
    horizon: typeof profile
    radial: number
  }
  let winner: Choice = { ...original, horizon: profile, radial }
  function beats(test: Choice, reference: Choice) {
    return (
      test.hit.trustworthy &&
      test.test.trustworthy &&
      test.train.trustworthy &&
      test.train.agreeing >= reference.train.agreeing + 2 &&
      test.test.agreeing >= reference.test.agreeing + 2 &&
      test.hit.fit.agreement >= reference.hit.fit.agreement
    )
  }
  function enoughRoom(option: Choice) {
    return option.train.columns - option.train.agreeing >= 2 && option.test.columns - option.test.agreeing >= 2
  }
  const start = winner
  const cancelled = () => signal.aborted
  // Require coverage toward both edges and improvement on held-out columns
  // before replacing the radial setting. Never edit the photo pixels.
  async function tryDistortion(base: Choice, offset: number) {
    if (!base.hit.trustworthy || base.test.columns - base.test.agreeing + base.train.columns - base.train.agreeing < 8)
      return
    if (enoughRoom(base) && raw.some((p) => p && p.x < width * 0.2) && raw.some((p) => p && p.x > width * 0.8)) {
      const corrections = [0, -0.02, 0.02, -0.04, 0.04, -0.06, 0.06, -maxRadial, maxRadial]
      for (const [i, k] of corrections.entries()) {
        if (k === radial) continue
        await checkpoint(offset + (0.08 * i) / corrections.length)
        const corrected = correctedSkyline(raw, width, height, k)
        const { bearing, roll, pitch } = base.hit
        const hit = searchOrientation({
          pose: { ...pose, bearing },
          profile: base.horizon,
          skyline: split(corrected, 1),
          hfovRange: range,
          headingSpan: 2,
          pitchRange: [pitch - 1, pitch + 1],
          rollRange: [roll - 1, roll + 1],
          cancelled,
        })
        if (!hit?.trustworthy) continue
        const measured = score(hit, corrected, base.horizon)
        if (!measured) continue
        const option = { ...base, ...measured, radial: k }
        // Lens and position can compensate for each other. A few extra
        // inliers alone cannot justify imposing curvature on the whole photo.
        if (
          !beats(option, base) ||
          option.hit.fit.agreeing < base.hit.fit.agreeing + 8 ||
          option.hit.meanLoss >= base.hit.meanLoss ||
          option.test.medianErrorPx > base.test.medianErrorPx + 0.5
        )
          continue
        results.push(option.hit)
        if (
          !winner.hit.trustworthy ||
          searchRank(option.hit) > searchRank(winner.hit) ||
          (searchRank(option.hit) === searchRank(winner.hit) && option.hit.meanLoss < winner.hit.meanLoss)
        )
          winner = option
      }
    }
  }
  await tryDistortion(start, firstShare)
  const alternatives: Choice[] = []
  for (let i = 0; i < 8 * rings.length && enoughRoom(start); i++) {
    await checkpoint(firstShare + 0.08 + ((0.84 - firstShare) * i) / (8 * rings.length))
    const stride = rings[Math.floor(i / 8)]
    const east = x + stride * Math.sin((i * Math.PI) / 4),
      north = y + stride * Math.cos((i * Math.PI) / 4)
    const h = heightAt(t, east, north),
      alt = eyeHeight > 25 ? z : h + eyeHeight
    if (!(alt > h)) continue
    const horizon = horizonAt(east, north, alt)
    // The nearby ring can use a confirmed heading. For larger offsets the
    // perspective may change enough to require a fresh full-circle sweep.
    const full = i >= 8 || !seed.trustworthy
    const heading = full
      ? searchOrientation({
          pose,
          profile: horizon,
          skyline: training,
          headingSpan: 180,
          pitchRange: [-55, 35],
          cancelled,
        })
      : seed
    if (!heading || heading.ambiguous) continue
    const hit = searchOrientation({
      pose: { ...pose, bearing: heading.bearing },
      profile: horizon,
      skyline: training,
      hfovRange: alsoCheckSeed && seed.hfov === undefined ? undefined : range,
      headingSpan: 3,
      pitchRange: [heading.pitch - 1, heading.pitch + 1],
      rollRange: [heading.roll - 1, heading.roll + 1],
      cancelled,
    })
    if (!hit?.trustworthy) continue
    const measured = score(hit, line, horizon)
    if (!measured) continue
    const option: Choice = { ...measured, horizon, eye: [east, north, alt], radial }
    if (!beats(option, start)) continue
    results.push(option.hit)
    alternatives.push(option)
    if (!winner.hit.trustworthy || searchRank(option.hit) > searchRank(winner.hit)) winner = option
  }
  if (winner.eye) await tryDistortion(winner, 0.92)
  const chosen = winner.eye
  if (
    chosen &&
    alternatives.some(
      (alt) =>
        alt.eye &&
        Math.hypot(alt.eye[0] - chosen[0], alt.eye[1] - chosen[1]) > Math.max(local, 100) &&
        searchRank(winner.hit) - searchRank(alt.hit) < winner.hit.fit.agreeing * 0.03,
    )
  ) {
    throw Error('Several locations fit this ridge. Choose a closer starting point or narrow the search.')
  }
  if (chosen && distance) {
    // Recheck the entire circle at the final location and lens, with all
    // the pixels. A local fit alone can miss a competing heading.
    const check = searchOrientation({
      pose: { ...pose, focalPx: height / (2 * Math.tan((winner.lens * rad) / 2)) },
      profile: winner.horizon,
      skyline: correctedSkyline(raw, width, height, winner.radial),
      headingSpan: 180,
      pitchRange: [-55, 35],
      cancelled,
    })
    if (
      !check?.trustworthy ||
      Math.abs(((check.bearing - winner.hit.bearing + 540) % 360) - 180) >= RUNNER_UP_MIN_DEGREES
    )
      throw Error('Cannot confirm this camera location. Check the map and try a smaller search.')
  }
  if (signal.aborted) throw Error('Cancelled')
  candidate(results)
  const suggestion = candidate([winner.hit])
  progress(1)
  return { ...suggestion, fov: winner.lens, eye: winner.eye, radial: winner.radial }
}
