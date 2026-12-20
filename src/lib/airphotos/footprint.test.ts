import { describe, expect, it } from 'vitest'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { parseCentroid, scaleNumber } from './frames'
import { frame } from './testFrames'
import {
  flightBearings,
  footprints,
  frameSize,
  imageCorners,
  knownRotation,
  placeInFootprint,
  pointInImage,
  rectangle,
  type XY,
} from './footprint'

const roll = (xy: XY[]) => xy.map((p, i) => ({ roll: 'bcx', frame: i + 1, xy: p }))
const along = (start: XY, deg: number, k: number, spacing = 1000): XY => [
  start[0] + k * spacing * Math.sin((deg * Math.PI) / 180),
  start[1] + k * spacing * Math.cos((deg * Math.PI) / 180),
]

describe('the catalogue record', () => {
  it('reads the scale denominator and nothing else', () => {
    expect(scaleNumber('1:31680')).toBe(31680)
    expect(scaleNumber(' 1:12,000 ')).toBe(12000)
    expect(scaleNumber('1:')).toBeNull()
    expect(scaleNumber(null)).toBeNull()
  })

  it('reads a WFS feature, keeping only the province’s own links', () => {
    const f = parseCentroid({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-126.5, 54.4] },
      properties: {
        AIRP_ID: 42,
        PHOTO_DATE: '1968-07-01Z',
        PHOTO_YEAR: 1968,
        SCALE: '1:31680',
        MEDIA: 'Film - BW',
        FILM_ROLL: 'bcx',
        FRAME_NUMBER: 7,
        THUMBNAIL_IMAGE_URL: 'https://openmaps.gov.bc.ca/thumbs/1968/bcx/bcx_007_thumb.jpg',
        FLIGHT_LOG_URL: 'https://elsewhere.example/log.jpg',
      },
    })
    expect(f).toMatchObject({ id: 42, date: '1968-07-01', year: 1968, scaleNumber: 31680, frame: 7 })
    expect(f?.thumbnailUrl).toMatch(/^https:\/\/openmaps\.gov\.bc\.ca\//)
    expect(f?.flightLogUrl).toBeNull()
    expect(parseCentroid({ geometry: { type: 'Point', coordinates: [-126, 54] }, properties: {} })).toBeNull()
  })
})

// The cases of fly's tests/testthat/test-fly_bearing.R, on the same coordinates.
describe('flight headings (fly_bearing)', () => {
  it('a line’s last frame takes the line’s bearing, not the turn’s (fly#87)', () => {
    const line1 = [0, 1, 2, 3, 4].map((k) => along([1_200_000, 1_000_000], 309, k))
    const start2: XY = [line1[4][0] + 9000, line1[4][1] + 9000]
    const line2 = [0, 1, 2, 3, 4].map((k) => along(start2, 129, k))
    const b = flightBearings(roll([...line1, ...line2]))
    b.slice(0, 5).forEach((v) => expect(v).toBeCloseTo(309, 9))
    b.slice(5).forEach((v) => expect(v).toBeCloseTo(129, 9))
  })

  it('a zero-length step gives no heading', () => {
    const b = flightBearings(
      roll([
        [1e6, 1e6],
        [1e6 + 700, 1e6 + 700],
        [1e6 + 1400, 1e6 + 1400],
        [1e6 + 1400, 1e6 + 1400],
      ]),
    )
    expect(b[2]).toBeCloseTo(45, 9)
    expect(b[3]).toBeNull()
  })

  it('a frame sharing its predecessor’s point keeps its forward bearing', () => {
    const pts: XY[] = [
      [0, 0],
      [700, 700],
      [700, 700],
      [1400, 1400],
      [2100, 2100],
    ]
    const b = flightBearings(roll(pts.map(([x, y]) => [x + 1e6, y + 1e6])))
    ;[0, 2, 3, 4].forEach((i) => expect(b[i]).toBeCloseTo(45, 9))
    const b2 = flightBearings(
      roll(
        (
          [
            [0, 0],
            [0, 0],
            [700, 700],
            [1400, 1400],
          ] as XY[]
        ).map(([x, y]) => [x + 1e6, y + 1e6]),
      ),
    )
    expect(b2[1]).toBeCloseTo(45, 9)
  })

  it('a short, off-line backward step does not capture a frame on the line', () => {
    const on = (k: number): XY => along([1e6, 1e6], 45, k)
    const off = (p: XY): XY => [p[0] + 300, p[1] - 300]
    const b = flightBearings(roll([on(0), on(1), on(2), off(on(2)), off(on(3)), off(on(4))]))
    expect(b[3]).toBeCloseTo(45, 9)
  })

  it('a step with no heading does not judge whether the line continues', () => {
    const pts: XY[] = [[0, 0], [0, 0], along([0, 0], 45, 1), [9000, -9000]]
    expect(flightBearings(roll(pts.map(([x, y]) => [x + 1e6, y + 1e6])))[2]).toBeCloseTo(45, 9)
  })

  it('frames on other rolls or not numbered next to each other are not neighbours', () => {
    const b = flightBearings([
      { roll: 'a', frame: 1, xy: [0, 0] },
      { roll: 'b', frame: 2, xy: [1000, 0] },
      { roll: 'a', frame: 3, xy: [2000, 0] },
    ])
    expect(b).toEqual([null, null, null])
  })
})

describe('frame sizes (fly_footprint without an elevation model)', () => {
  it('sizes film from the 9-inch negative and the scale', () => {
    expect(frameSize(frame())).toEqual({ basis: 'film', halfCross: 1371.6, halfAlong: 1371.6 })
    expect(frameSize(frame({ media: 'Film - Colour IR', scale: '1:31680', scaleNumber: 31680 })).halfCross).toBeCloseTo(
      3621.024,
      6,
    )
    expect(frameSize(frame({ scale: '', scaleNumber: null })).basis).toBe('no-scale')
  })

  it('sizes digital from the calibrated camera’s pixels and the ground sample distance, never the nominal scale', () => {
    const digital = frame({
      media: 'Digital - Colour',
      gsdCm: 10,
      cameraCalibrationUrl: 'https://openmaps.gov.bc.ca/thumbs/calibration/40112365_2015.zip',
    })
    expect(frameSize(digital)).toEqual({ basis: 'digital', halfCross: 865.5, halfAlong: 565.5 })
    expect(frameSize({ ...digital, gsdCm: null }).basis).toBe('no-scale')
    expect(frameSize({ ...digital, cameraCalibrationUrl: 'https://x/10210206_2015.zip' }).basis).toBe('unknown-camera')
    expect(frameSize({ ...digital, cameraCalibrationUrl: null }).basis).toBe('unknown-camera')
    expect(frameSize(frame({ media: 'Paper print' })).basis).toBe('unknown-format')
  })

  it('puts ring vertex 1 at bearing + 225 degrees from the centre, as fly pins it', () => {
    for (const bearing of [0, 37, 90, 200]) {
      const [v1] = rectangle([0, 0], 100, 100, bearing)
      const az = ((Math.atan2(v1[0], v1[1]) * 180) / Math.PI + 360) % 360
      expect(az).toBeCloseTo((bearing + 225) % 360, 9)
    }
  })
})

describe('where the picture lies', () => {
  const centre: XY = [1_200_000, 1_000_000]
  // A roll flying due east: frame 2's heading is 90°.
  const frames = [0, 1, 2].map((k) => frame({ id: k + 1, frame: k + 1, xy: along(centre, 90, k, 1500) }))
  const fp = footprints(frames)[1]

  it('rotates the footprint onto the heading', () => {
    expect(fp.bearing).toBeCloseTo(90, 6)
    const ahead = along(fp.centre, 90, 1, 1000)
    expect(placeInFootprint(fp, ahead)!.along).toBeCloseTo(1000 / 1371.6, 6)
    expect(placeInFootprint(fp, ahead)!.across).toBeCloseTo(0, 6)
  })

  it('maps the picture’s corners by the quarter turn (fly_georef_gcps)', () => {
    // Rotation 0: the picture's top points along the heading (east), so a point ahead is near its top.
    const ahead = along(fp.centre, 90, 1, 1000)
    expect(pointInImage(fp, 0, ahead)!.v).toBeCloseTo(0.5 - 1000 / 2743.2, 6)
    expect(pointInImage(fp, 0, ahead)!.u).toBeCloseTo(0.5, 6)
    // Rotation 90: the top points a quarter clockwise of the heading (south), so the point ahead is on the left.
    expect(pointInImage(fp, 90, ahead)!.u).toBeCloseTo(0.5 - 1000 / 2743.2, 6)
    // 270 puts the top-left pixel on the rear-left ground corner, fly's digital mapping.
    expect(imageCorners(fp, 270)[0]).toEqual(fp.ring[0])
  })

  it('knows a rotation only where fly measured one', () => {
    expect(knownRotation(frame({ roll: 'bc5282' }))).toEqual({ rotation: 0, source: 'roll' })
    expect(knownRotation(frame({ media: 'Digital - Colour' }))).toEqual({ rotation: 270, source: 'digital' })
    expect(knownRotation(frame({ roll: 'bc9999' }))).toBeNull()
  })

  it('round-trips through WGS84 to the metre', () => {
    const [lon, lat] = albersToLngLat(...centre)
    const back = lngLatToAlbers(lon, lat)
    expect(Math.hypot(back[0] - centre[0], back[1] - centre[1])).toBeLessThan(0.01)
  })
})
