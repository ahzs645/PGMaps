/**
 * Illustrative plane SH wave in a homogeneous shallow layer. Geometry comes
 * from the city scene. The excitation, wave speed and oscillator parameters
 * are synthetic, with no local ground, event or structural calibration.
 */
export const CITY_S_WAVE_SPEED = 500 // m/s
export const CITY_S_CENTER_TIME = 2 // scene seconds
export const CITY_S_PULSE_DURATION = 12
export const CITY_QUAKE_DURATION = 24
export const CITY_SWAY_GAIN = 50
export const CITY_DAMPING = 0.05 // fraction of critical damping

/** First arrival in scene seconds. Bearing is travel clockwise from north.
 * For horizontal propagation the delay depends only on along-track distance. */
export function cityArrival(east: number, north: number, bearing: number) {
  const angle = ((bearing % 360) * Math.PI) / 180
  const distance = east * Math.sin(angle) + north * Math.cos(angle)
  return CITY_S_CENTER_TIME + distance / CITY_S_WAVE_SPEED
}

/** Simplified first period in seconds. Assume 0.1 s per 3 m storey and
 * limit the illustration to the period range covered by the pulse. */
export function cityPeriod(height: number) {
  return Math.min(3, Math.max(0.2, height / 30))
}

// Synthetic ground acceleration. Each pair gives cycles in 12 s and m/s².
// Multiplication by a Hann window is equivalent to adding the two adjacent
// cosine terms below. All have integer, nonzero cycle counts so the pulse
// starts and ends smoothly with zero net ground velocity and displacement.
const TWO_PI = 2 * Math.PI
const harmonics = [
  [4, 0.09],
  [7, 0.12],
  [11, -0.15],
  [17, -0.2],
  [24, 0.25],
  [34, -0.36],
  [48, 0.5],
  [58, -0.41],
].flatMap(([cycles, amplitude]) =>
  [-1, 0, 1].map((offset) => ({
    frequency: (TWO_PI * (cycles + offset)) / CITY_S_PULSE_DURATION,
    acceleration: amplitude * (offset === 0 ? 0.5 : -0.25),
  })),
)

function freeMotion(t: number, decay: number, damped: number, c: number, s: number) {
  return Math.exp(-decay * t) * (c * Math.cos(damped * t) + s * Math.sin(damped * t))
}

/** Unit-strength, unexaggerated relative displacement in metres, evaluated
 * directly at elapsed seconds since arrival. A single mass at the roof obeys
 * x'' + 2 ζω x' + ω² x = −ground acceleration, starting from rest. */
export function cityResponse(height: number, elapsed: number) {
  if (!(elapsed > 0 && height > 0) || !Number.isFinite(elapsed) || !Number.isFinite(height)) return 0
  const natural = TWO_PI / cityPeriod(height)
  const decay = CITY_DAMPING * natural
  const damped = natural * Math.sqrt(1 - CITY_DAMPING ** 2)
  const driven = elapsed < CITY_S_PULSE_DURATION
  let forced = 0
  let initial = 0
  let velocity = 0
  for (const { frequency, acceleration } of harmonics) {
    const stiffness = natural * natural - frequency * frequency
    const loss = 2 * decay * frequency
    const factor = -acceleration / (stiffness * stiffness + loss * loss)
    const cosine = stiffness * factor
    const sine = loss * factor
    initial += cosine
    velocity += frequency * sine
    if (driven) forced += cosine * Math.cos(frequency * elapsed) + sine * Math.sin(frequency * elapsed)
  }
  // Cancel both initial conditions. After the packet ends, subtract the
  // same response delayed by one packet. Its periodic forced terms cancel.
  const c = -initial
  const s = (decay * c - velocity) / damped
  const transient = freeMotion(elapsed, decay, damped, c, s)
  return driven ? forced + transient : transient - freeMotion(elapsed - CITY_S_PULSE_DURATION, decay, damped, c, s)
}

/** Signed *display* metres at the roof, with the footprint fixed.
 * Positive is right of travel, i.e. east/north [cos θ, −sin θ].
 * Apply only once per building, scaling each vertex by its relative height. */
export function citySway(east: number, north: number, height: number, bearing: number, strength: number, time: number) {
  if (!(time > 0 && time < CITY_QUAKE_DURATION && strength > 0 && height > 0) || !Number.isFinite(strength)) return 0
  const displacement = cityResponse(height, time - cityArrival(east, north, bearing))
  // Visual limits and a smooth loop reset, never applied to the oscillator.
  const bound = Math.min(8, 0.1 * height)
  const display = CITY_SWAY_GAIN * Math.min(1, strength) * displacement
  const remaining = CITY_QUAKE_DURATION - time
  const fade = remaining >= 3 ? 1 : 0.5 - 0.5 * Math.cos((remaining * Math.PI) / 3)
  return fade * Math.min(bound, Math.max(-bound, display))
}
