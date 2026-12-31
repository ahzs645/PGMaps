import { describe, expect, it } from 'vitest'
import { commandFor, defaultKeys, keyName, keyOf, readKeys, withKey } from './deskKeys'

describe('the keys of the photo workplace', () => {
  it('saves with A until another key is set', () => {
    expect(commandFor(defaultKeys, 'a')).toBe('save')
    const keys = withKey(defaultKeys, 'save', 'k')
    expect(commandFor(keys, 'a')).toBeUndefined()
    expect(commandFor(keys, 'k')).toBe('save')
    expect(commandFor(withKey(keys, 'save'), 'k')).toBeUndefined()
  })
  it('gives a key to one command only', () => {
    const keys = withKey(defaultKeys, 'cannot', 'a')
    expect(keys).toEqual({ next: 's', edit: 'e', cannot: 'a' })
  })
  it('takes no key that the map or a form already uses', () => {
    for (const key of ['n', 'U', 'r', '?', '/', ' ', 'Enter', 'ArrowLeft', 'Tab', 'Escape', 'Shift'])
      expect(keyOf({ key })).toBe(undefined)
    expect(keyOf({ key: 'a', metaKey: true })).toBe(undefined)
    expect(keyOf({ key: 'A' })).toBe('a')
    expect(keyOf({ key: '1' })).toBe('1')
    expect(keyName('a')).toBe('A')
  })
  it('reads back what was kept, and only what makes sense', () => {
    const keys = withKey(defaultKeys, 'cannot', 'x')
    expect(readKeys(JSON.stringify(keys))).toEqual(keys)
    expect(readKeys('{}')).toEqual({})
    expect(readKeys('{"save":"a","next":"a","cannot":"Enter","gone":"g"}')).toEqual({ save: 'a' })
    for (const bad of [null, '', 'nonsense', '[]', 'null']) expect(readKeys(bad)).toBe(defaultKeys)
  })
})
