import { describe, expect, it } from 'vitest'
import { besideTip } from './over-the-edge-place'

const room = { width: 1000, height: 800 }
const card = { width: 200, height: 300 }
const at = (x: number, y: number, size = room) => besideTip({ x, y }, card, size, 12, 8)

describe('the place of a card beside a point', () => {
  it('is over the point, and under it where the window ends above', () => {
    expect(at(500, 600)).toEqual({ left: 400, top: 288 })
    expect(at(500, 200)).toEqual({ left: 400, top: 212 })
  })
  it('stays in the window at its sides', () => {
    expect(at(20, 600).left).toBe(8)
    expect(at(990, 600).left).toBe(792)
  })
  it('is on the side with more room where there is none over or under it', () => {
    const low = { width: 1000, height: 400 }
    expect(at(300, 200, low)).toEqual({ left: 312, top: 50 })
    expect(at(700, 200, low)).toEqual({ left: 488, top: 50 })
  })
})
