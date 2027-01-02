import { expect, it } from 'vitest'
import { channelFor } from '../attributes'
import type { Cloud } from '../cloud'
import { NO_FILTERS, selectRows } from '../sceneData'
import { boxCode, moveSide, openSides, plotBox, readBox, startBox, type ClipBox } from './clip'

const model = { id: 'm', label: 'M', instance: new Int32Array(4).fill(1) }
const cloud = {
  size: 40,
  heightRange: [-0.4, 21.3],
  ids: new Uint32Array(4),
  positions: Float32Array.from([10, 10, 5, 30, 10, 5, 10, 10, -2, 20.1, 10, 30]),
  models: [model],
} as unknown as Cloud
const box: ClipBox = { keep: 'inside', low: [0, 0, -1], high: [20.1, 40, 22] }
const kept = (clip: ClipBox) => [
  ...selectRows(cloud, channelFor(cloud, model, 'height'), model, { ...NO_FILTERS, box: clip }).visible,
]

it('keeps what is inside, or exactly the rest', () => {
  expect(kept(box)).toEqual([1, 0, 1, 1])
  expect(kept({ ...box, keep: 'outside' })).toEqual([0, 1, 0, 0])
})
it('leaves a side at the edge of the plot open, and cuts where it was moved', () => {
  expect(openSides(cloud, box)).toMatchObject({
    low: [-Infinity, -Infinity, -Infinity],
    high: [Math.fround(20.1), Infinity, Infinity],
  })
  expect(kept({ ...box, low: [0, 0, 0] })).toEqual([1, 0, 0, 1])
})
it('starts round the picked return and stays in the plot', () => {
  expect(startBox(cloud)).toEqual({ keep: 'inside', low: [10, 10, -1], high: [30, 30, 22] })
  expect(startBox(cloud, [2, 38, 7], 'outside')).toEqual({ keep: 'outside', low: [0, 33, -1], high: [7, 40, 22] })
})
it('moves a side no further than the plot and the opposite side', () => {
  expect(moveSide(cloud, box, 0, 'low', 50).low[0]).toBe(20)
  expect(moveSide(cloud, box, 0, 'high', 50).high[0]).toBe(40)
  expect(moveSide(cloud, box, 2, 'low', -9).low[2]).toBe(plotBox(cloud).low[2])
})
it('goes through a link unchanged and refuses a broken one', () => {
  expect(readBox(cloud, boxCode(box))).toEqual(box)
  for (const bad of [
    null,
    '',
    'in',
    'in,0,0,0,1,1',
    'near,0,0,0,1,1,1',
    'in,0,0,0,1,1,x',
    'in,0,0,0,1,1,',
    'in,5,0,0,5,1,1',
    'in,0,0,0,99,1,1',
  ])
    expect(readBox(cloud, bad)).toBeNull()
})
