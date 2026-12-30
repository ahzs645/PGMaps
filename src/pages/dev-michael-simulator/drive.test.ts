import { describe, expect, it } from 'vitest'
import {
  choose,
  freshRun,
  jobStep,
  practice,
  recover,
  restoreRun,
  saveRun,
  score,
  tick,
  position,
  restKeys,
  type Run,
} from './core/drive'
import { practiceAction } from './core/fieldwork'
import { course } from './core/trail'
import { jobFor } from './core/jobs'
import { alongLeg, clockText, legs, locate, replayAt, stages } from './core/route'
import { chapters, FILM_DURATION, FIRST_STOP, indexOf, stops } from './core/trip'

const throttle = { ...restKeys(), forward: true }
function succeed(r: Run) {
  const step = jobStep(r)!
  const answer = step.challenge ? practiceAction(r, step.challenge) : step.choices.findIndex((c) => !c.wrong)
  expect(answer).toBeGreaterThanOrEqual(0)
  choose(r, answer)
}

describe('Nevada drive', () => {
  it('can complete the entire trip by driving, without a single roadside pickup and after reloading every task', () => {
    let r = freshRun()
    expect(r.gear).toBe('N')
    tick(r, throttle, 0.1)
    expect(r.distance).toBe(0)
    const visited = new Set<number>()
    const repairs = new Set<string>()
    const camps = new Set<string>()
    for (let n = 0; n < 50000 && !r.finished; n++) {
      const { stop, stage } = position(r)
      visited.add(stage.chapter)
      if (r.task) {
        r = restoreRun(JSON.parse(saveRun(r)))
        if (jobFor(r.index)?.repair) repairs.add(stop.id)
        if (stop.kind === 'camp') camps.add(stop.id)
        succeed(r)
      } else {
        tick(r, throttle, 0.1)
      }
    }
    expect(r.finished).toBe(true)
    expect(r.index).toBe(indexOf('vegas'))
    expect(r.repairs).toBe(repairs.size)
    expect(r.camps).toBe(camps.size)
    expect(r.camps).toBe(10)
    expect(r.repairs).toBeGreaterThan(10)
    expect(r.kit).toContain('axe')
    expect(r.kit).toContain('cookies')
    expect(r.packed).toBe(true)
    expect(visited.size).toBe(chapters.length)
  })
  it('stops at each chapter for practice without modifying the save', () => {
    for (const stage of stages) {
      const r = practice(Math.max(FIRST_STOP, stage.first))
      expect(stops[r.index].chapter).toBe(stage.chapter)
      expect(r.task || r.on).toBe(true)
      expect(r.finished).toBe(false)
    }
  })
  it('chooses a line, recovers and brakes', () => {
    const r = practice(indexOf('descent'))
    for (let i = 0; i < 55; i++) tick(r, { ...throttle, right: true }, 1 / 30)
    expect(r.lateral).toBeGreaterThan(1)
    expect(r.distance).toBeGreaterThan(2)
    for (let i = 0; i < 50; i++) tick(r, { ...restKeys(), brake: true }, 1 / 30)
    expect(r.speed).toBe(0)
    r.energy = 0
    recover(r)
    expect(r.lateral).toBe(0)
    expect(r.energy).toBeGreaterThan(0)
  })
  it('recognises a part on the correct shoulder and skips a search', () => {
    const r = practice(indexOf('jump'))
    const p = course[0].pickups[0]
    expect(r.towing).toBe(true)
    r.distance = stops[r.index].approach * 0.6
    r.lateral = p.x
    tick(r, throttle, 0.05)
    expect(r.kit).toContain('alloy')
    expect(score(r)).toBe(60)
    expect(restoreRun(JSON.parse(saveRun(r))).pickups).toBe(1)
    for (let i = 0; i < 240 && !r.task; i++) tick(r, throttle, 0.1)
    choose(r, 2)
    expect(r.stumbles).toBe(1)
    expect(r.task).toBe(true)
    choose(r, 0)
    expect(r.towing).toBe(false)
    expect(r.kit).not.toContain('alloy')
  })
  it('parks at zero on release or braking, including steep sections', () => {
    for (const stop of ['descent', 'climb', 'highway'] as const) {
      for (const brake of [true, false]) {
        const r = practice(indexOf(stop))
        r.speed = 0.014
        for (let i = 0; i < 120; i++) tick(r, { ...restKeys(), brake }, 1 / 60)
        expect([r.speed, r.distance, r.seconds]).toEqual([0, 0, 0])
      }
    }
  })
  it('starts each practice task at the start of the work with a valid save', () => {
    for (const [index, stop] of stops.entries()) {
      if (!jobFor(index)) continue
      const r = practice(index, true)
      expect(r.task, stop.id).toBe(true)
      expect(r.index).toBe(index)
      expect(r.distance).toBe(stop.approach)
      expect(r.step).toBe(0)
      expect(restoreRun(JSON.parse(saveRun(r))).index).toBe(index)
      for (let n = 0; n < 60 && r.index === index; n++) succeed(r)
      expect(r.index).toBeGreaterThan(index)
    }
  })
  it('rejects corrupt, impossible and stale checkpoints', () => {
    const run = freshRun()
    for (const bad of [
      null,
      {},
      { version: 1, run: { ...run, step: 1, on: false } },
      { version: 1, run: { ...run, pickups: 8 } },
      { version: 1, run: { ...run, finished: true } },
      { version: 1, run: { ...run, index: 10000 } },
      { version: 1, run: { ...run, water: -1 } },
      { version: 1, run: { ...run, step: 8 } },
    ])
      expect(() => restoreRun(bad)).toThrow()
  })
})

describe('Film correspondence', () => {
  it('resolves every marked timestamp, including the out-of-order montage and the repeat trip', () => {
    const ids = new Set<string>()
    for (const [i, stop] of stops.entries()) {
      expect(ids.has(stop.id)).toBe(false)
      ids.add(stop.id)
      expect(replayAt(stop.at).stop.id, stop.id).toBe(stop.id)
      expect(stop.at).toBeLessThanOrEqual(stop.until)
      expect(stop.until).toBeLessThanOrEqual(FILM_DURATION)
      expect(locate(i).lng).toBeCloseTo(stop.point[0], 5)
      if (legs[i].length > 1) {
        const mid = locate(i, 0.56)
        expect(alongLeg(i, [mid.lng, mid.lat])).toBeCloseTo(0.56, 2)
      }
    }
    expect(clockText(FILM_DURATION)).toBe('41:05')
    expect(replayAt(1360).stop.id).toBe('beatty')
    expect(replayAt(1372).stop.id).toBe('return')
    expect(replayAt(1896).stop.id).toBe('pahrump')
  })
  it('handles every edit, hold and transfer without a nonfinite position', () => {
    for (let t = 0; t < FILM_DURATION; t += 0.25) {
      const { lng, lat, s, heading, stage } = replayAt(t)
      if (
        !(
          s >= 0 &&
          s <= stage.size + 0.0001 &&
          lng >= -120 &&
          lng < -115 &&
          lat > 35.8 &&
          lat < 40 &&
          Number.isFinite(heading)
        )
      )
        throw Error('Film at ' + t)
    }
  })
})
