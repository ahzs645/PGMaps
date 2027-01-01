import { describe, expect, it } from 'vitest'
import labels from './wall-labels.json'
import { plainShell } from './exteriorShell'
import { holds, readLabels, relabel, type WallShape } from './wallLabels'

const shape: WallShape = { floor: '1', at: [500, 500], action: 'wall', ring: [0, 0, 1000, 0, 1000, 1000, 0, 1000] }

describe('wall labels', () => {
  it('reads the labels kept with the map and refuses an incomplete one', () => {
    expect(readLabels(labels)).toHaveLength(labels.length)
    expect(() => readLabels([{ floor: '1', at: [1, 2], action: 'paint' }])).toThrow(/incomplete/)
    expect(() => readLabels([{ floor: '6', at: [1, 2], action: 'keep' }])).toThrow(/incomplete/)
    expect(() => readLabels([{ floor: '1', at: [1, 2], action: 'gap' }])).toThrow(/incomplete/)
    const square = { floor: '4', at: [1, 2], action: 'gap', size: 1200, turn: 15.5 }
    expect(readLabels([square])).toEqual([square])
    expect(readLabels(relabel([], '1', [1, 2], undefined, 'gap'))).toHaveLength(1)
  })

  it('answers a shape once, wherever in it the earlier label was', () => {
    expect(holds(shape, [900, 100])).toBe(true)
    expect(holds(shape, [1100, 100])).toBe(false)
    const first = relabel([{ floor: '2', at: [900, 100], action: 'keep' }], '1', [900, 100], shape, 'solid')
    const second = relabel(first, '1', shape.at, shape, 'remove')
    expect(second).toEqual([
      { floor: '2', at: [900, 100], action: 'keep' },
      { floor: '1', at: [500, 500], action: 'remove' },
    ])
    expect(relabel(second, '1', shape.at, shape)).toHaveLength(1)
  })
})

it('swaps exterior triangles for straight walls and keeps the shared ones first', () => {
  const shell = {
    positions: new Float32Array(27),
    colors: new Uint8Array(27),
    indices: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    common: 3,
    solidEnd: 9,
  } as Parameters<typeof plainShell>[0]
  const plain = plainShell(shell, {
    omit: [1],
    walls: [
      [0, 0, 2000, 0, -600, 0, 0x758c9c],
      [0, 0, 2000, 0, 4400, 7400, 0x758c9c],
    ],
  })
  expect([plain.common, plain.solidEnd, plain.indices.length]).toEqual([9, 18, 18])
  expect(Array.from(plain.indices.subarray(9, 12))).toEqual([6, 7, 8])
  expect(Array.from(plain.positions.subarray(27, 30))).toEqual([0, expect.closeTo(-0.6), 0])
  expect(Array.from(plain.colors.subarray(27, 30))).toEqual([0x75, 0x8c, 0x9c])
})
