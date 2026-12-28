import { describe, expect, it } from 'vitest'
import { mapCameraAction } from '@/lib/geo/mapCameraKeys'
import { editorKey, editorKeys, nudgeBy, type KeyPress, type KeyState } from './editorKeys'

const idle: KeyState = { drawing: false, canNudge: false, canRemove: false, steps: 4 }
const press = (key: string, more: Partial<KeyPress> = {}, state: Partial<KeyState> = {}) =>
  editorKey({ key, ...more }, { ...idle, ...state })
/** A target inside whatever matches one of the selectors. */
const within = (...roles: string[]) => ({
  tagName: 'DIV',
  closest: (selector: string) => roles.some((role) => selector.includes(role)),
})

describe('editor keys', () => {
  it('undoes and does again with the usual keys', () => {
    expect(press('z', { ctrlKey: true })?.action).toBe('undo')
    expect(press('z', { metaKey: true })?.action).toBe('undo')
    expect(press('Z', { metaKey: true, shiftKey: true })?.action).toBe('redo')
    expect(press('y', { ctrlKey: true })?.action).toBe('redo')
    expect(press('y', { metaKey: true })).toBeUndefined()
  })
  it('leaves the browser, the site and the map their own', () => {
    for (const key of ['r', 'f', 's', 'k', 'p', 'l', 'd', 'c', '1', '/'])
      expect(press(key, { ctrlKey: true }), 'Ctrl+' + key).toBeUndefined()
    for (const key of ['q', 'd', '1', 'ArrowLeft']) expect(press(key, { altKey: true }), 'Alt+' + key).toBeUndefined()
    for (const key of 'abcdefghijklmnopqrstuvwxyz[]/0123456789')
      if (press(key)) expect(mapCameraAction({ key }), key).toBeNull()
  })
  it('does nothing while someone types or a dialog or menu is open', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) expect(press('d', { target: { tagName } })).toBeUndefined()
    expect(press('z', { ctrlKey: true, target: { tagName: 'INPUT' } })).toBeUndefined()
    for (const role of ['dialog', 'menu', 'listbox']) expect(press('Escape', { target: within(role) })).toBeUndefined()
    expect(press('d', { isComposing: true })).toBeUndefined()
  })
  it('opens only the steps there are', () => {
    expect(press('4')).toEqual({ action: 'step', step: 4 })
    expect(press('5')).toBeUndefined()
    expect(press('6', {}, { steps: 6 })).toEqual({ action: 'step', step: 6 })
  })
  it('finishes a line with Enter, but not when Enter presses a button or adds a point at the cross', () => {
    const drawing = { drawing: true }
    expect(press('Enter')).toBeUndefined()
    expect(press('Enter', {}, drawing)?.action).toBe('finish')
    expect(press('Enter', { target: within('button') }, drawing)).toBeUndefined()
    expect(press('Enter', {}, { drawing: true, cross: true })).toBeUndefined()
    expect(press('Backspace', {}, { drawing: true, cross: true })).toBeUndefined()
    expect(press('Backspace', {}, { drawing: true, canRemove: true })?.action).toBe('back')
  })
  it('keeps the arrows for the map until something can be moved', () => {
    expect(press('ArrowUp')).toBeUndefined()
    expect(press('ArrowUp', { shiftKey: true }, { canNudge: true })).toEqual({
      action: 'nudge',
      key: 'ArrowUp',
      far: true,
    })
    expect(press('ArrowUp', { target: within('slider') }, { canNudge: true })).toBeUndefined()
    expect(press('Delete')).toBeUndefined()
    expect(press('Delete', {}, { canRemove: true })?.action).toBe('remove')
  })
  it('repeats only what makes sense while a key is held', () => {
    expect(press('d', { repeat: true })).toBeUndefined()
    expect(press('ArrowUp', { repeat: true }, { canNudge: true })?.action).toBe('nudge')
  })
  it('copies with P and Shift+P, also with Caps Lock', () => {
    expect(press('p')?.action).toBe('copy')
    expect(press('P')?.action).toBe('copy')
    expect(press('P', { shiftKey: true })?.action).toBe('copyMetres')
    expect(press('D', { shiftKey: true })).toBeUndefined()
    expect(press('?', { shiftKey: true })?.action).toBe('help')
  })
  it('lists every key that does something, once', () => {
    const shown = editorKeys.map((k) => k.keys.join('+'))
    expect(new Set(shown).size).toBe(shown.length)
    const state = { ...idle, canNudge: true, canRemove: true }
    const answers = (keys: readonly string[]) => {
      const [last] = keys.slice(-1)
      const key = { Esc: 'Escape', '1–9': '1', '↓': 'ArrowDown' }[last] ?? last.toLowerCase()
      const named = ['Delete', 'Backspace', 'Enter'].find((k) => k === last) ?? key
      return editorKey(
        { key: named, shiftKey: keys.includes('Shift'), ctrlKey: keys.includes('Mod') },
        { ...state, drawing: last === 'Enter' },
      )?.action
    }
    for (const { action, keys, also } of editorKeys) {
      expect(answers(keys), keys.join('+')).toBe(action)
      if (also) expect(answers(also), also.join('+')).toBe(action)
    }
  })
  it('moves the way the arrow points on a turned map', () => {
    const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]))
    near(nudgeBy('ArrowUp', false, 0), [0, 0.2])
    near(nudgeBy('ArrowRight', true, 0), [2, 0])
    // With east at the top, up is east.
    near(nudgeBy('ArrowUp', false, 90), [0.2, 0])
  })
})
