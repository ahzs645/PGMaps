import { describe, expect, it } from 'vitest'
import { localFrame, type LngLat } from '../routeTools/geometry'
import { readActivitySettings, withActivitySettings } from './settings'
import {
  readWalkAlerts,
  startWalk,
  stepWalk,
  turnBackDelay,
  walkAlertSummary,
  wantsAlerts,
  type WalkAlert,
  type WalkAlertSettings,
  type WalkRoute,
} from './walkAlerts'

const frame = localFrame([-122.8, 53.9])
const at = (x: number, y: number): LngLat => frame.toLngLat(x, y)
const square: LngLat[] = [at(0, 0), at(400, 0), at(400, 400), at(0, 400), at(0, 0)]
const loop: WalkRoute = {
  kind: 'loop',
  name: 'Lake loop',
  path: square,
  forks: [
    { point: at(400, 0), along: 400, turn: 'left', name: 'Ridge' },
    { point: at(400, 30), along: 430, turn: 'straight' },
  ],
  back: [{ point: at(0, 400), along: 400, turn: 'right', name: 'Shore' }],
}

/** Walks along the corners at 1.4 m/s, a fix every 7 m, and returns each alert with where it came. */
function walk(
  corners: LngLat[],
  options: { route?: WalkRoute; settings?: WalkAlertSettings; units?: 'metric' | 'imperial'; restart?: boolean } = {},
) {
  let progress = startWalk()
  const heard: (WalkAlert & { metres: number })[] = []
  let metres = 0
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = frame.toXY(corners[i - 1])
    const [bx, by] = frame.toXY(corners[i])
    const length = Math.hypot(bx - ax, by - ay)
    for (let d = 0; d < length; d += 7) {
      const t = ((metres + d) / 1.4) * 1000
      const point = at(ax + ((bx - ax) * d) / length, ay + ((by - ay) * d) / length)
      if (options.restart) progress = JSON.parse(JSON.stringify(progress))
      const next = stepWalk(progress, { point, t, activeMs: t }, options)
      progress = next.progress
      heard.push(...next.alerts.map((a) => ({ ...a, metres: metres + d })))
    }
    metres += length
  }
  return { heard, progress }
}

describe('walk alerts', () => {
  it('says which way to go once per fork, one fork at a time, then halfway', () => {
    const { heard, progress } = walk(square, { route: loop, restart: true })
    expect(heard.map((a) => [a.kind, a.body])).toEqual([
      ['fork', 'Go left on Ridge.'],
      ['fork', 'Keep straight.'],
      ['halfway', expect.stringMatching(/back to where you started/)],
    ])
    expect(heard[0].metres).toBeGreaterThanOrEqual(350)
    expect(heard[0].metres).toBeLessThan(362)
    expect(heard[1].metres).toBeGreaterThanOrEqual(400)
    expect(heard[2].metres).toBeGreaterThanOrEqual(800)
    expect(heard[2].metres).toBeLessThan(815)
    expect(progress.reversed).toBeUndefined()
  })

  it('follows a loop walked the other way round', () => {
    const { heard, progress } = walk([...square].reverse(), { route: loop })
    expect(progress.reversed).toBe(true)
    expect(heard.map((a) => a.body)[0]).toBe('Go right on Shore.')
    expect(heard.map((a) => a.kind)).toEqual(['fork', 'halfway'])
  })

  it('honours 20 m, off, and leaving and rejoining the way', () => {
    const near = walk(square, { route: loop, settings: { fork: 20 } }).heard
    expect(near[0].metres).toBeGreaterThanOrEqual(380)
    expect(walk(square, { route: loop, settings: { fork: false, halfway: false } }).heard).toEqual([])
    const detour = [at(0, 0), at(200, 0), at(200, 200), at(400, 200), at(400, 400), at(0, 400)]
    expect(walk(detour, { route: loop }).heard.map((a) => a.kind)).toEqual(['halfway'])
  })

  it('counts kilometres or miles without a planned way, and not GPS wander or a jump', () => {
    const straight = [at(0, 0), at(2100, 0)]
    const { heard } = walk(straight, { settings: { split: true } })
    expect(heard.map((a) => a.title)).toEqual(['1 km', '2 km'])
    expect(heard[1].body).toMatch(/^Last km in 1[12]:\d\d, 2[34]:\d\d in all\.$/)
    expect(walk(straight, { settings: { split: true }, units: 'imperial' }).heard.map((a) => a.title)).toEqual([
      '1 mile',
    ])
    let progress = startWalk()
    for (let i = 0; i < 400; i++)
      progress = stepWalk(progress, { point: at((i % 2) * 8, 0), t: i * 5000, activeMs: i * 5000 }, {}).progress
    expect(progress.metres).toBe(0)
    progress = stepWalk(progress, { point: at(900, 0), t: 400 * 5000, activeMs: 0 }, {}).progress
    expect(progress.metres).toBe(0)
  })

  it('turns back on time only when nothing is planned', () => {
    expect(turnBackDelay({ turnBack: 30 }, 0)).toBe(1_800_000)
    expect(turnBackDelay({ turnBack: 30 }, 600_000)).toBe(1_200_000)
    expect(turnBackDelay({ turnBack: 30 }, 1_800_000)).toBeNull()
    expect(turnBackDelay({ turnBack: 30 }, 0, loop)).toBeNull()
    expect(turnBackDelay(undefined, 0)).toBeNull()
  })

  it('turns back once on the first fix past the time, and finds the way again after a pause', () => {
    const settings = { turnBack: 15 as const }
    let step = stepWalk(startWalk(), { point: at(0, 0), t: 0, activeMs: 899_000 }, { settings })
    expect(step.alerts).toEqual([])
    step = stepWalk(step.progress, { point: at(5, 0), t: 5000, activeMs: 904_000 }, { settings })
    expect(step.alerts).toEqual([
      { kind: 'turn-back', title: 'Time to turn back', body: expect.stringMatching(/^15 minutes out/) },
    ])
    step = stepWalk(step.progress, { point: at(12, 0), t: 9000, activeMs: 908_000 }, { settings })
    expect(step.alerts).toEqual([])

    // 100 m in, paused, resumed 270 m further along: the distance is not counted, the next fork is still given.
    let progress = startWalk()
    for (let x = 0; x <= 100; x += 10)
      progress = stepWalk(
        progress,
        { point: at(x, 0), t: x * 700, activeMs: x * 700, since: 0 },
        { route: loop },
      ).progress
    const before = progress.metres
    const resumed = { point: at(370, 0), t: 900_000, activeMs: 80_000, since: 895_000 }
    const next = stepWalk(progress, resumed, { route: loop })
    expect(next.progress.metres).toBe(before)
    expect(next.alerts.map((a) => a.body)).toEqual(['Go left on Ridge.'])
  })

  it('sums up the choices', () => {
    expect(walkAlertSummary(undefined)).toBe('A planned walk: forks 50 m ahead, halfway. Any other recording: nothing.')
    expect(walkAlertSummary({ fork: false, turnBack: 30, split: true }, 'imperial')).toBe(
      'A planned walk: halfway, each mile. Any other recording: turning back after 30 min, each mile.',
    )
  })

  it('asks for leave to notify only when there is something to say', () => {
    expect(wantsAlerts(undefined)).toBe(false)
    expect(wantsAlerts({ turnBack: 45 })).toBe(true)
    expect(wantsAlerts(undefined, loop)).toBe(true)
    expect(wantsAlerts({ fork: false, halfway: false, turnBack: 45 }, loop)).toBe(false)
  })

  it('stores only choices that differ from the defaults', () => {
    expect(readWalkAlerts({ fork: 50, halfway: true, turnBack: 7, split: false })).toBeUndefined()
    expect(readWalkAlerts({ fork: 20, halfway: false, turnBack: 30, split: true })).toEqual({
      fork: 20,
      halfway: false,
      turnBack: 30,
      split: true,
    })
    const settings = withActivitySettings({ activity: 'hike' }, { walkAlerts: { fork: false } })
    expect(settings).toEqual({ activity: 'hike', walkAlerts: { fork: false } })
    expect(readActivitySettings({ walkAlerts: {} })).toBeUndefined()
  })
})
