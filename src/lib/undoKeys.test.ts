import { expect, it } from 'vitest'
import { undoKey } from './undoKeys'

const press = (key: string, held: Partial<Parameters<typeof undoKey>[0]> = {}) =>
  undoKey({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...held })

it('reads undo and redo on either platform and leaves every other key alone', () => {
  for (const held of [{ ctrlKey: true }, { metaKey: true }]) {
    expect(press('z', held)).toBe('undo')
    expect(press('Z', { ...held, shiftKey: true })).toBe('redo')
    expect(press('y', held)).toBe('redo')
    expect(press('s', held)).toBeNull()
  }
  expect(press('z')).toBeNull()
  // AltGr+Z types a letter on several keyboards.
  expect(press('z', { ctrlKey: true, altKey: true })).toBeNull()
})
