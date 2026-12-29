import { expect, it } from 'vitest'
import { DEFAULT_VIEW } from './cityModel'
import { cityTextureSizes, followsPointer } from './scene'

it('holds the displayed lens for a selected main on mouse release while allowing touch placement', () => {
  const main = { kind: 'main', index: 4 } as const
  expect(followsPointer(DEFAULT_VIEW, main)).toBe(false)
  expect(followsPointer(DEFAULT_VIEW, main, true)).toBe(true)
  expect(followsPointer(DEFAULT_VIEW, null)).toBe(true)
  expect(followsPointer(DEFAULT_VIEW, { kind: 'buildings', index: 2 })).toBe(true)
  for (const touch of [false, true]) {
    expect(followsPointer({ ...DEFAULT_VIEW, locked: [5, 10] }, null, touch)).toBe(false)
    expect(followsPointer({ ...DEFAULT_VIEW, mode: 'overview' }, null, touch)).toBe(false)
    expect(followsPointer({ ...DEFAULT_VIEW, mode: 'surface' }, null, touch)).toBe(false)
  }
})

it('keeps both phone orientations on the smaller terrain and shadow textures', () => {
  const compact = { terrain: 2048, shadows: 1024 }
  const desktop = { terrain: 3072, shadows: 2048 }
  expect(cityTextureSizes(390, 792, 4096)).toEqual(compact)
  expect(cityTextureSizes(844, 338, 4096)).toEqual(compact)
  expect(cityTextureSizes(759, 732, 4096)).toEqual(compact)
  expect(cityTextureSizes(760, 560, 4096)).toEqual(compact)
  expect(cityTextureSizes(760, 561, 4096)).toEqual(desktop)
  expect(cityTextureSizes(1240, 732, 4096)).toEqual(desktop)
  expect(cityTextureSizes(1240, 732, 2048)).toEqual({ terrain: 2048, shadows: 2048 })
  expect(cityTextureSizes(844, 338, 1024)).toEqual({ terrain: 1024, shadows: 1024 })
})
