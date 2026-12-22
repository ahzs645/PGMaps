import { describe, expect, it } from 'vitest'
import { floorFade, floorReplaced } from './floorLayer'

describe('campus and room transitions', () => {
  it('keeps a prepared floor invisible and reverses mid-zoom without a jump', () => {
    let time = 0
    const floor = floorFade(() => time)
    time = 500
    expect(floor.opacity()).toBe(0)
    expect(floor.settled()).toBe(true)
    floor.setShown(true)
    time += 110
    expect(floor.opacity()).toBe(0.5)
    floor.setShown(false)
    expect(floor.opacity()).toBe(0.5)
    time += 55
    expect(floor.opacity()).toBe(0.25)
    floor.setShown(true)
    time += 165
    expect(floor.settled()).toBe(true)
    expect(floor.opacity()).toBe(1)
    floor.setShown(false)
    time += 110
    expect(floor.opacity()).toBe(0.5)
    floor.setShown(false)
    time += 110
    expect(floor.opacity()).toBe(0)
    expect(floor.settled()).toBe(true)
  })
  it('fades the floor before only once the new one covers it', () => {
    let time = 0
    const before = floorFade(() => time)
    before.setShown(true)
    time = 220
    const next = floorFade(() => time)
    next.setShown(true)
    time += 110
    expect(floorReplaced(next, before)).toBe(false)
    expect(before.opacity()).toBe(1)
    time += 110
    expect(floorReplaced(next, before)).toBe(false)
    time += 110
    // Never both part way: nothing under them shows through.
    expect([next.opacity(), before.opacity()]).toEqual([1, 0.5])
    expect(floorReplaced(next, before)).toBe(false)
    time += 110
    expect(floorReplaced(next, before)).toBe(true)
  })
})
