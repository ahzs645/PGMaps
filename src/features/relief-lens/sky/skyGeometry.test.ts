import { describe, expect, it } from 'vitest'
import {
  domePath,
  domePixel,
  domeScale,
  domeTurn,
  dotsPath,
  labelsThatFit,
  moonLitPath,
  pixelsPerAltitude,
  pixelsPerBearing,
  stripPath,
  stripPixels,
  stripSky,
  type SkyScale,
} from './skyGeometry'

const strip = (from: number, to: number, wrap = false): SkyScale => ({
  x: (bearing) => ((wrap ? (((bearing - from) % 360) + 360) % 360 : bearing - from) / (to - from)) * 720,
  y: (altitude) => 200 - altitude * 5,
  width: 720,
  height: 200,
  minAltitude: 0,
  maxAltitude: 40,
})
const moves = (path: string) => (path.match(/M/g) ?? []).length
const spans = (path: string) => {
  const xs = path
    .split(/[ML]/)
    .filter(Boolean)
    .map((pair) => Number(pair.split(',')[0]))
  return Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i])))
}

describe('the strip', () => {
  it('reads its scales, even where the compass wraps', () => {
    expect(pixelsPerBearing(strip(0, 360))).toBeCloseTo(2)
    expect(pixelsPerBearing(strip(180.5, 540.5, true))).toBeCloseTo(2)
    expect(pixelsPerAltitude(strip(0, 360))).toBeCloseTo(5)
  })

  it('finds bearings on charts that run past north', () => {
    expect(stripPixels({ bearing: 10, altitude: 0 }, strip(300, 420))).toEqual([{ x: 420, y: 200 }])
    expect(stripPixels({ bearing: 180, altitude: 0 }, strip(300, 420))).toEqual([])
    expect(stripPixels({ bearing: 10, altitude: 0 }, strip(300, 660, true))).toHaveLength(1)
  })

  it('draws a path across north as one line, or as two ends of a wrapped chart', () => {
    const across = Array.from({ length: 41 }, (_, i) => ({ bearing: (340 + i) % 360, altitude: 10 }))
    expect(moves(stripPath(across, strip(300, 420)))).toBe(1)
    const wrapped = stripPath(across, strip(0, 360, true))
    expect(moves(wrapped)).toBe(2)
    expect(spans(wrapped.split('M')[1])).toBeLessThan(5)
  })

  it('leaves out what is off the chart', () => {
    expect(
      stripPath(
        [
          { bearing: 100, altitude: 80 },
          { bearing: 101, altitude: 80 },
        ],
        strip(0, 360),
      ),
    ).toBe('')
  })

  it('clips to the skyline in the order of the chart', () => {
    const xs = [...stripSky(strip(300, 420), () => 5).matchAll(/[ML](-?[\d.]+),/g)]
      .map(([, x]) => Number(x))
      .slice(1, -1)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    expect(xs[0]).toBeLessThanOrEqual(0)
    expect(xs[xs.length - 1]).toBeGreaterThanOrEqual(719)
  })
})

describe('the dome', () => {
  const scale = domeScale(360, 18)
  it('has the zenith in the middle, north up and east right as on the map', () => {
    expect(domePixel({ bearing: 77, altitude: 90 }, scale)).toEqual({ x: 180, y: 180 })
    const north = domePixel({ bearing: 0, altitude: 0 }, scale)
    expect(north.x).toBeCloseTo(180)
    expect(north.y).toBeCloseTo(180 - scale.radius)
    expect(domePixel({ bearing: 90, altitude: 0 }, scale).x).toBeCloseTo(180 + scale.radius)
    expect(domePixel({ bearing: 90, altitude: 0 }, domeScale(360, 18, 'overhead')).x).toBeCloseTo(180 - scale.radius)
  })

  it('breaks a path where it goes under', () => {
    const points = [10, 0, -20, -40, -20, 0, 10].map((altitude, i) => ({ bearing: i, altitude }))
    expect(moves(domePath(points, scale))).toBe(2)
  })

  it('turns a direction on the sky to the drawing in both views', () => {
    for (const view of ['map', 'overhead'] as const) {
      const at = domeScale(360, 18, view)
      const from = { bearing: 130, altitude: 1 }
      const angle = (to: { bearing: number; altitude: number }) => {
        const a = domePixel(from, at)
        const b = domePixel(to, at)
        return ((Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI + 360) % 360
      }
      const turn = (tilt: number) => ((domeTurn(130, tilt, view) % 360) + 360) % 360
      expect(angle({ bearing: 130, altitude: 1.1 })).toBeCloseTo(turn(0), 0)
      expect(angle({ bearing: 130.1, altitude: 1 })).toBeCloseTo(turn(90), 0)
    }
  })
})

describe('marks', () => {
  it('shapes the Moon by its lit part', () => {
    // A half Moon's edge is straight, a gibbous one bulges into the dark side, a crescent does not.
    expect(moonLitPath(10, 0.5)).toContain('A0.00,10.00 0 0,0')
    expect(moonLitPath(10, 0.9)).toContain('A8.00,10.00 0 0,1 0,-10.00')
    expect(moonLitPath(10, 0.1)).toContain('A8.00,10.00 0 0,0 0,-10.00')
  })

  it('draws a dot for each star in one path', () => {
    expect(
      moves(
        dotsPath([
          { x: 1, y: 1, r: 1 },
          { x: 5, y: 5, r: 2 },
        ]),
      ),
    ).toBe(2)
  })

  it('keeps labels off each other, trying each one’s places in turn', () => {
    const box = (x: number) => ({ x, y: 0, width: 10, height: 10 })
    const kept = labelsThatFit([
      { key: 'a', box: box(0) },
      { key: 'b', box: box(5) },
      { key: 'b', box: box(20) },
      { key: 'b', box: box(40) },
    ])
    expect(kept.map(({ key, box: { x } }) => [key, x])).toEqual([
      ['a', 0],
      ['b', 20],
    ])
  })
})
