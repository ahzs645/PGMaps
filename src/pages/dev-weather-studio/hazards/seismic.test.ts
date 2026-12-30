import { describe, expect, it } from 'vitest'
import type { Earthquake } from './earthquakes'
import { BODY_WAVES, camera, INITIAL_VIEW, localKm, seismicVolume, waveSections } from './seismic'

function quake(eventId: string, lon: number, depth?: number): Earthquake {
  return {
    eventId,
    title: eventId,
    depth,
    color: '#ffffff',
    geometry: { type: 'Point', coordinates: [lon, 0] },
    from: 1,
    magnitude: 5,
    rows: [],
  }
}
const focus = quake('selected', 179.5, 12)

describe('Local earthquake volume', () => {
  it('keeps true epicentral distances and compass directions across the dateline', () => {
    const east = localKm([179.5, 0], [-179.5, 0])
    expect(east.east).toBeCloseTo(111.195, 3)
    expect(east.north).toBeCloseTo(0)
    const nw = localKm([0, 70], [-1, 71])
    expect(nw.east).toBeLessThan(0)
    expect(nw.north).toBeGreaterThan(110)
    expect(Math.hypot(nw.east, nw.north)).toBeCloseTo(nw.distance)
  })
  it('includes each focus once, clips by radius, preserves negative depths and skips missing depths', () => {
    const { points, bottom, shallow, enhanced } = seismicVolume(
      focus,
      [
        focus,
        quake('across', -179.8, -1.5),
        quake('deep', 179.7, 555),
        quake('far', -179, 30),
        quake('unknown', 179.51),
      ],
      100,
    )
    expect(points.map(({ event }) => event.eventId)).toEqual(['selected', 'across', 'deep'])
    expect(shallow).toBe(-1.5)
    expect(bottom).toBeGreaterThan(555)
    expect(enhanced).toBe(1)
  })
  it('draws east to the right, north up and depth down at a zero bearing', () => {
    const vol = seismicVolume(focus, [], 250)
    const view = camera(vol, { azimuth: 0, elevation: 30 }, 1, 740, 510)
    const p = view.project(0, 0, 0)
    expect(view.project(5, 0, 0).x - p.x).toBeCloseTo(5 * view.scale)
    expect(view.project(0, 10, 0).y - p.y).toBeCloseTo(-5 * view.scale)
    expect(view.project(0, 0, 10).y - p.y).toBeCloseTo(10 * Math.cos(Math.PI / 6) * view.scale)
    const side = camera(vol, { azimuth: 90, elevation: 30 }, vol.enhanced, 740, 510)
    expect(side.project(0, 10, 0).x - side.project(0, 0, 0).x).toBeCloseTo(10 * side.scale)
    expect(side.project(0, 0, 10).y - side.project(0, 0, 0).y).toBeCloseTo(
      10 * Math.cos(Math.PI / 6) * vol.enhanced * side.scale,
    )
  })
  it('fits every cylinder rim on phones and aligns geography with the surface positions', () => {
    for (const depth of [3, 600]) {
      const volume = seismicVolume(quake('selected', 179.5, depth), [], 250)
      const {
        project,
        surface: [a, b, c, d, e, f],
      } = camera(volume, INITIAL_VIEW, volume.enhanced, 320, 260)
      for (let i = 0; i < 36; i++) {
        const x = 250 * Math.sin(i),
          y = 250 * Math.cos(i)
        const top = project(x, y, 0)
        expect(top.x).toBeCloseTo(a * x + c * y + e)
        expect(top.y).toBeCloseTo(b * x + d * y + f)
        expect(top.x).toBeGreaterThan(0)
        expect(top.x).toBeLessThan(320)
        expect(top.y).toBeGreaterThan(0)
        expect(project(x, y, volume.bottom).y).toBeLessThan(260)
      }
    }
  })
  it('measures in physical km before display exaggeration and clips fronts at the surface', () => {
    expect(waveSections(10, 0, 100, 40)).toEqual([])
    const [p, s] = BODY_WAVES.map((w) => waveSections(10, w.speed * 2, 100, 40)[0])
    expect(p[0].z).toBe(0)
    expect(p[0].distance).toBeCloseTo(Math.sqrt(12 ** 2 - 10 ** 2))
    expect(s[0]).toEqual({ z: 3, distance: 0 })
    expect(p[p.length - 1].z).toBe(22)
  })
  it('shows separate upper and lower caps when the shell crosses the side walls', () => {
    const caps = waveSections(100, 130, 100, 200)
    expect(caps).toHaveLength(2)
    for (const { z, distance } of caps.flat()) {
      expect(distance).toBeLessThanOrEqual(100 + 1e-7)
      expect(Math.hypot(z - 100, distance)).toBeCloseTo(130)
    }
    expect(waveSections(100, 142, 100, 200)).toEqual([])
  })
})
