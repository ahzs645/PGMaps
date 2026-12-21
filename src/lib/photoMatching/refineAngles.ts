/** Shared angular search. A terrain profile and an urban outline have
 * different evidence, but both refine the camera in degrees, coarse to fine.
 * Higher scores win. Break ties by mean distance from the measured edges. */
export function refineAngles<T extends { value: number; mean: number }>(
  score: (bearingOffset: number, pitchOffset: number) => T,
  bearingRange: number,
  pitchRange: number,
) {
  let best = { bearing: 0, pitch: 0, ...score(0, 0) }
  if (bearingRange <= 0 && pitchRange <= 0) return best
  function pass(db: number, dp: number, bw: number, pw: number) {
    const around = best
    for (let x = -bw; x <= bw + 1e-9; x += db) {
      for (let y = -pw; y <= pw + 1e-9; y += dp) {
        const bearing = around.bearing + x
        const pitch = around.pitch + y
        const result = score(bearing, pitch)
        if (result.value > best.value || (result.value === best.value && result.mean < best.mean))
          best = { bearing, pitch, ...result }
      }
    }
  }
  pass(0.25, 0.1, bearingRange, pitchRange)
  pass(0.05, 0.02, Math.min(0.3, bearingRange), Math.min(0.12, pitchRange))
  return best
}
