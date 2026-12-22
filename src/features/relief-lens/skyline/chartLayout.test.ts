import { describe, expect, it } from 'vitest'
import { SKYLINE_FLAG, type PeakSight, type Skyline } from '@pgmaps/geo-toolkit/terrain/skyline'
import {
  bearingTicks,
  peakAtBearing,
  placePeakLabels,
  skylineAltitudeRange,
  skylineChartScales,
  skylineLayers,
} from './chartLayout'
import { layerParts, sectionFrame } from '@/lib/section'

const COUNT = 360

function madeSkyline(altitude: (bearing: number) => number, distance: (bearing: number) => number = () => 5000) {
  return {
    count: COUNT,
    altitude: Float32Array.from({ length: COUNT }, (_, i) => altitude(i)),
    distance: Float32Array.from({ length: COUNT }, (_, i) => distance(i)),
    flags: new Uint8Array(COUNT),
  } as unknown as Skyline
}

const sight = (
  name: string,
  bearing: number,
  altitude: number,
  status: PeakSight['status'] = 'visible',
): PeakSight => ({
  peak: { name, lng: 0, lat: 0 },
  status,
  bearing,
  altitude,
  distanceMeters: 9000,
  elevationMeters: 2000,
  marginArcminutes: 10,
  toleranceArcminutes: 2,
  certain: true,
})

const plot = { left: 40, right: 760, top: 40, bottom: 200, minAltitude: -1, maxAltitude: 19 }
const circle = skylineChartScales({ ...plot, startBearing: 0, spanDegrees: 360 })
/** 120° centred on north. */
const part = skylineChartScales({ ...plot, startBearing: -60, spanDegrees: 120 })

describe('scales', () => {
  it('places bearings and altitudes', () => {
    expect(circle.x(0)).toBe(40)
    expect(circle.x(90)).toBe(220)
    expect(circle.x(359)).toBeCloseTo(758)
    expect(circle.y(-1)).toBe(200)
    expect(circle.y(19)).toBe(40)
    expect(circle.bearingAt(circle.x(123))).toBeCloseTo(123)
  })

  it('carries a view across north, with what is behind outside the plot', () => {
    expect(part.x(0)).toBe(400)
    expect(part.x(330)).toBe(220)
    expect(part.x(30)).toBe(580)
    expect(part.x(180) < part.left || part.x(180) > part.right).toBe(true)
    expect(part.bearingAt(220)).toBeCloseTo(330)
  })

  it('breaks a track where it goes round the back', () => {
    const track = [340, 350, 0, 10].map((bearing) => ({ bearing, altitude: 5 }))
    expect(circle.path(track).match(/M/g)).toHaveLength(2)
    expect(part.path(track).match(/M/g)).toHaveLength(1)
  })

  it('chooses round ticks', () => {
    expect(bearingTicks(circle).map((tick) => tick.bearing)).toContain(90)
    expect(bearingTicks(part, 100).map((tick) => tick.bearing)).toEqual([300, 330, 0, 30, 60])
  })

  it('never stretches a plain into mountains, and includes what is asked for', () => {
    const [low, high] = skylineAltitudeRange(
      madeSkyline(() => 0.1),
      [],
      undefined,
    )
    expect(high - low).toBeGreaterThan(2)
    expect(
      skylineAltitudeRange(
        madeSkyline(() => 0.1),
        [],
        [0, 30],
      )[1],
    ).toBeGreaterThan(30)
    expect(
      skylineAltitudeRange(
        madeSkyline(() => 1),
        [sight('Hidden', 1, 40, 'hidden')],
        undefined,
      )[1],
    ).toBeLessThan(5)
  })
})

describe('skyline layers', () => {
  const frame = sectionFrame({ width: 760, height: 200 }, [0, 360], [-1, 19], {
    left: 40,
    top: 40,
    right: 0,
    bottom: 0,
  })
  /** Each layer as the chart draws it: four grounds, then the certain and the uncertain line. */
  const drawn = (skyline: Skyline) => {
    const { layers, uncertain } = skylineLayers(skyline, 0, 360)
    const paths = layers.map((layer) => layerParts(layer, frame)[0]?.d ?? '')
    return { ground: paths.slice(0, 4), certain: paths[4], uncertain: paths[5], spans: uncertain }
  }
  it('splits the ground by distance and closes round to north', () => {
    const paths = drawn(
      madeSkyline(
        () => 3,
        (b) => (b < 180 ? 5000 : 30_000),
      ),
    )
    expect(paths.ground.map((d) => d.length > 0)).toEqual([false, true, true, false])
    expect(paths.certain.startsWith('M40 ')).toBe(true)
    expect(paths.certain).toMatch(/L760 [\d.]+$/)
    expect(paths.uncertain).toBe('')
  })

  it('marks doubtful and unread bearings, and draws no line through the unread', () => {
    const skyline = madeSkyline((b) => (b >= 100 && b < 110 ? NaN : 3))
    skyline.flags[200] = SKYLINE_FLAG.rivalRidge
    const paths = drawn(skyline)
    expect(paths.certain.match(/M/g)).toHaveLength(3)
    expect(paths.uncertain.match(/M/g)).toHaveLength(1)
    expect(paths.spans).toEqual([
      [99, 110],
      [199, 201],
    ])
  })

  it('carries a view past north either way', () => {
    const skyline = madeSkyline((b) => b / 100)
    const { layers } = skylineLayers(skyline, -60, 60)
    const { points } = layers[4]
    expect([points[0].x, points[points.length - 1].x]).toEqual([-60, 60])
    expect(points[0].y).toBeCloseTo(3)
  })
})

describe('peak labels', () => {
  const measure = (text: string) => text.length * 6
  const boxes = (labels: ReturnType<typeof placePeakLabels>['labels']) =>
    labels.map(({ textX, textY, textWidth }) => [textX, textX + textWidth, textY - 10, textY + 2])

  it('puts no label over another, nor over the skyline', () => {
    const skyline = madeSkyline((b) => 5 + 3 * Math.sin(b / 9))
    const sights = Array.from({ length: 40 }, (_, i) =>
      sight(`Mount Number ${i}`, i * 9, skyline.altitude[i * 9], i % 3 ? 'visible' : 'borderline'),
    )
    const { labels, dropped } = placePeakLabels(sights, skyline, circle, { measure })
    expect(labels.length + dropped.length).toBe(40)
    expect(labels.length).toBeGreaterThan(8)
    const all = boxes(labels)
    all.forEach(([l, r, t, b], i) => {
      expect(l).toBeGreaterThanOrEqual(circle.left)
      expect(r).toBeLessThanOrEqual(circle.right)
      expect(t).toBeGreaterThanOrEqual(-1)
      all.slice(i + 1).forEach(([l2, r2, t2, b2]) => expect(r <= l2 || l >= r2 || b <= t2 || t >= b2).toBe(true))
      for (let x = l; x <= r; x += 2)
        expect(b).toBeLessThanOrEqual(circle.y(skyline.altitude[Math.round(circle.bearingAt(x)) % 360]) + 1)
    })
  })

  it('leaves out hidden peaks and those out of view', () => {
    const skyline = madeSkyline(() => 3)
    const { labels, dropped } = placePeakLabels(
      [sight('Hidden', 10, 3, 'hidden'), sight('Behind', 180, 3), sight('Ahead', 0, 3)],
      skyline,
      part,
      { measure },
    )
    expect(labels.map((label) => label.sight.peak.name)).toEqual(['Ahead'])
    expect(dropped).toEqual([])
  })

  it('finds the peak meant at a bearing, across north', () => {
    const sights = [sight('A', 359.5, 3), sight('B', 5, 3), sight('C', 0.2, 9, 'hidden')]
    expect(peakAtBearing(sights, 0.2, 1)?.peak.name).toBe('A')
    expect(peakAtBearing(sights, 2.5, 1)).toBeNull()
  })
})
