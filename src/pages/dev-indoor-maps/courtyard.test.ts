import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { BURIED, courtyardPieces, courtyardPlaces, fireCircle, LAMP_HEIGHT, lampPosts } from './courtyard'
import { venueFrame } from './mapFloors'
import { pieceVertices } from './solids'
import { groundDistance } from '../dev-georeference/transforms'

const frame = venueFrame('main', fitCampus(original))
const grounds = courtyardPlaces.map((_, i) => 760 + i / 10)
const courtyardVertices = (dark: boolean, buried: number) =>
  pieceVertices(frame, dark, (start) => courtyardPieces(start, grounds, buried))

/** Every vertex as metres from its nearest place and above that place's ground. */
function read(vertices: Float32Array) {
  const places = courtyardPlaces.map((at, i) => frame.locate(at, grounds[i]))
  const metre = Math.hypot(...frame.put(1, 0, 0))
  return Array.from({ length: vertices.length / 6 }, (_, k) => {
    const [x, y, z] = vertices.subarray(k * 6, k * 6 + 3)
    const away = places.map(([a, b]) => Math.hypot(x - a, y - b) / metre)
    const place = away.indexOf(Math.min(...away))
    return { place, away: away[place], up: (z - places[place][2]) / frame.metre }
  })
}

describe('Courtyard lamps and fire circle', () => {
  it('stands each piece on its own ground at its photographed size', () => {
    const points = read(courtyardVertices(false, BURIED))
    courtyardPlaces.forEach((_, place) => {
      const own = points.filter((p) => p.place === place)
      const circle = place === lampPosts.length
      expect(Math.min(...own.map((p) => p.up))).toBeCloseTo(-BURIED, 1)
      expect(Math.max(...own.map((p) => p.up))).toBeCloseTo(circle ? fireCircle.seat : LAMP_HEIGHT, 1)
      expect(Math.max(...own.map((p) => p.away))).toBeCloseTo(circle ? fireCircle.outer : 0.3, 1)
    })
  })

  it('leaves nothing below ground for a floor, which has no terrain to hide it', () => {
    const points = read(courtyardVertices(false, 0))
    expect(Math.min(...points.map((p) => p.up))).toBeGreaterThan(-0.05)
  })

  it('leaves two facing gaps between the benches', () => {
    const { benches } = fireCircle
    const open = benches.map(([, to], i) => (benches[(i + 1) % 4][0] - to + 720) % 360)
    expect(open.filter((gap) => gap > 20)).toHaveLength(2)
    expect(open.filter((gap) => gap <= 2)).toHaveLength(2)
  })

  it('keeps every lamp clear of the others and of the fire circle', () => {
    for (const [i, a] of courtyardPlaces.entries())
      for (const b of courtyardPlaces.slice(i + 1)) expect(groundDistance(a, b)).toBeGreaterThan(5)
  })

  it('draws finite positions and colours in both appearances', () => {
    for (const dark of [false, true]) {
      const vertices = courtyardVertices(dark, BURIED)
      expect(vertices.every(Number.isFinite)).toBe(true)
      expect(vertices.every((v, i) => i % 6 < 3 || (v >= 0 && v <= 1))).toBe(true)
    }
  })
})
