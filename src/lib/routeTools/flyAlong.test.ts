import { describe, expect, it } from 'vitest'
import { localFrame, type LngLat } from './geometry'
import { planFlyAlong, routeStations } from './flyAlong'

const frame = localFrame([-122.75, 53.92])
const at = (x: number, y: number): LngLat => frame.toLngLat(x, y)

describe('fly along', () => {
  // North, then a turn to the north-west that crosses north in heading terms (0° to 315°).
  const route = [at(0, 0), at(0, 2000), at(-1500, 3500)]

  it('builds stations with the heading of the segment leaving each', () => {
    const stations = routeStations([at(0, 0), at(0, 0), at(0, 1000)])
    expect(stations).toHaveLength(2)
    expect(stations[0].bearing).toBeCloseTo(0, 3)
    expect(stations[1].metres).toBeCloseTo(1000, 0)
  })

  it('flies from start to end in the planned time, looking ahead on the line', () => {
    const plan = planFlyAlong(route, { metresPerSecond: 100 })
    expect(plan.static).toBe(false)
    expect(plan.durationSeconds).toBeCloseTo(plan.lengthMetres / 100, 6)
    const start = plan.poseAt(0)
    expect(start.metres).toBe(0)
    // The camera looks 150 m ahead, north of the start.
    expect(frame.toXY(start.center)[1]).toBeCloseTo(150, 0)
    expect(plan.poseAt(plan.durationSeconds).done).toBe(true)
    expect(plan.poseAt(plan.durationSeconds * 2).fraction).toBe(1)
  })

  it('turns across north the short way', () => {
    const plan = planFlyAlong(route, { metresPerSecond: 100, lookAheadMetres: 50 })
    let previous = plan.poseAt(0).bearing
    for (let s = 0.5; s <= plan.durationSeconds; s += 0.5) {
      const { bearing } = plan.poseAt(s)
      const step = Math.abs(((bearing - previous + 540) % 360) - 180)
      expect(step).toBeLessThan(30)
      previous = bearing
    }
    expect(previous).toBeCloseTo(315, 0)
  })

  it('tilts up where the ground behind rises', () => {
    const flat = planFlyAlong(route, { pitch: 60 })
    const climb = planFlyAlong(route, {
      pitch: 60,
      // The ground falls 300 m over the first kilometre: behind is higher than ahead.
      elevations: { distances: [0, 1000, 3600], elevations: [1500, 1200, 1200] },
    })
    const t = flat.durationSeconds * 0.2
    expect(flat.poseAt(t).pitch).toBe(60)
    expect(climb.poseAt(t).pitch).toBeLessThan(60)
  })

  it('eases in from the camera it starts at', () => {
    const plan = planFlyAlong(route, { introSeconds: 2 })
    const from = { center: at(5000, 5000), bearing: 90, pitch: 0, zoom: 10 }
    expect(plan.poseAt(0, from).zoom).toBeCloseTo(10, 6)
    expect(plan.poseAt(3, from).zoom).toBeCloseTo(plan.poseAt(3).zoom, 6)
  })

  it('is a static overview with reduced motion or a route too short to fly', () => {
    const still = planFlyAlong(route, { reducedMotion: true })
    expect(still.static).toBe(true)
    expect(still.durationSeconds).toBe(0)
    expect(still.overview.bounds[0]).toBeLessThan(still.overview.bounds[2])
    expect(planFlyAlong([at(0, 0), at(0, 5)]).static).toBe(true)
  })
})
