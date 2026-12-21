import { describe, expect, it } from 'vitest'
import { floorFade } from './floorLayer'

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
})
