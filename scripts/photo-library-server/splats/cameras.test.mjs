import { Buffer } from 'node:buffer'
import { expect, it } from 'vitest'
import { shotsOf } from './cameras.mjs'

const int = (value) => {
  const bytes = Buffer.alloc(4)
  bytes.writeInt32LE(value)
  return bytes
}
const long = (value) => {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64LE(BigInt(value))
  return bytes
}
const numbers = (...values) => Buffer.from(Float64Array.from(values).buffer)

it('reads where a photo was taken from and which way it looks', () => {
  const cameras = Buffer.concat([
    ...[long(2), int(1), int(1), long(900), long(1200), numbers(1000, 1080, 450, 600)],
    ...[int(2), int(2), long(1200), long(900), numbers(720, 600, 450, 0.01)],
  ])
  // From (10, 20, 1.6), level, looking north: right is east, down is down, ahead is north.
  const half = Math.SQRT1_2
  const north = [int(7), numbers(half, half, 0, 0, -10, 1.6, -20), int(1), Buffer.from('b.jpg\0')]
  // At the origin, looking straight up.
  const up = [int(8), numbers(1, 0, 0, 0, 0, 0, 0), int(2), Buffer.from('a.jpg\0')]
  const images = Buffer.concat([long(2), ...north, long(2), Buffer.alloc(48), ...up, long(0)])
  const [a, b] = shotsOf(cameras, images)
  expect(a).toEqual({ name: 'a.jpg', at: [0, 0, 0], ahead: [0, 0, 1], down: [0, 1, 0], focal: 0.8, wide: 4 / 3 })
  expect(b.name).toBe('b.jpg')
  expect(b.at).toEqual([10, 20, 1.6])
  expect(b.ahead).toEqual([0, 1, 0])
  expect(b.down).toEqual([0, 0, -1])
  expect(b).toMatchObject({ focal: 0.9, wide: 0.75 })
})

it('says so when a camera model is not known', () => {
  const cameras = Buffer.concat([long(1), int(1), int(99), long(10), long(10)])
  expect(() => shotsOf(cameras, long(0))).toThrow('99')
})
