import { createElement, type ReactElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AcceptedCamera } from './AcceptedCamera'
import { CandidateCard } from './CandidateCard'
import { wrapWords } from './drawCheckSheet'
import { PhotoRow } from './PhotoRow'
import { PairMarks, PointPairsTable } from './PointPairs'

let renderer: ReactTestRenderer | undefined
afterEach(() => {
  act(() => renderer?.unmount())
  renderer = undefined
})
function show(element: ReactElement) {
  act(() => {
    renderer = create(element)
  })
  return renderer!.root
}
const words = (node: ReactTestInstance): string =>
  node.children.map((child) => (typeof child === 'string' ? child : words(child))).join('')
const named = (root: ReactTestInstance, name: string) =>
  root.find((node) => typeof node.type === 'string' && node.props['aria-label'] === name)
const button = (root: ReactTestInstance, text: string) =>
  root.find((node) => node.type === 'button' && words(node) === text)

const row = {
  id: 'p4',
  n: 2,
  on: true,
  stale: false,
  pixel: [100, 50] as [number, number],
  solvedPixel: { x: 104, y: 53 },
  residualPx: 5,
  residualMeters: 0.42,
  heldOutPx: null,
  heldOutMeters: null,
}

describe('paired points', () => {
  it('shows a point’s errors by its number, and switches or removes it by its id', () => {
    const onSwitch = vi.fn()
    const onRemove = vi.fn()
    const root = show(createElement(PointPairsTable, { rows: [row], onSwitch, onRemove }))
    expect(root.findAllByType('td').map(words)).toEqual(['2', 'yes', '5.0', '0.4', '–', ''])
    act(() => named(root, 'Use point 2 in the solve').props.onChange({ target: { checked: false } }))
    act(() => named(root, 'Remove pair 2').props.onClick())
    expect(onSwitch).toHaveBeenCalledWith('p4', false)
    expect(onRemove).toHaveBeenCalledWith('p4')
  })

  it('says which point is farthest off, and when a camera without it lost it', () => {
    const near = { ...row, id: 'p5', n: 3, heldOutPx: 4 }
    const lost = { ...row, id: 'p6', n: 4, heldOutPx: Infinity }
    const root = show(createElement(PointPairsTable, { rows: [near, lost], onSwitch: vi.fn(), onRemove: vi.fn() }))
    const cells = root.findAllByType('td').map(words)
    expect(cells.filter((cell) => cell.includes('farthest off'))).toHaveLength(1)
    expect(cells.slice(6)).toEqual(['4', 'yes · farthest off', '5.0', '0.4', 'lost', ''])
  })

  it('leaves removal to the map when the comparison only switches check points', () => {
    const onSwitch = vi.fn()
    const root = show(createElement(PointPairsTable, { rows: [row], onSwitch }))
    expect(root.findAllByType('td').map(words)).toEqual(['2', 'yes', '5.0', '0.4', '–'])
    expect(root.findAllByType('button')).toHaveLength(0)
    act(() => named(root, 'Use point 2 in the solve').props.onChange({ target: { checked: false } }))
    expect(onSwitch).toHaveBeenCalledWith('p4', false)
  })

  it('moves a mark with the arrow keys and keeps it on the photo', () => {
    const onMove = vi.fn()
    const root = show(
      createElement(PairMarks, {
        size: { width: 200, height: 100 },
        marks: [{ ...row, pixel: [195, 50] as [number, number] }],
        onMove,
      }),
    )
    const press = (key: string, shiftKey = false) =>
      act(() =>
        named(root, 'Move point 2').props.onKeyDown({
          key,
          shiftKey,
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        }),
      )
    press('ArrowUp')
    press('ArrowRight', true)
    press('a')
    expect(onMove.mock.calls).toEqual([
      ['p4', [195, 49]],
      ['p4', [200, 50]],
    ])
  })

  it('selects a detail without letting a click alter its coordinates', () => {
    const onSelect = vi.fn()
    const root = show(
      createElement(PairMarks, { size: { width: 200, height: 100 }, marks: [row], onSelect, selectedId: 'p4' }),
    )
    const point = named(root, 'Select point 2')
    expect(point.props['aria-pressed']).toBe(true)
    expect(point.props.onPointerDown).toBeUndefined()
    act(() => point.props.onClick({ stopPropagation: vi.fn() }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('p4')
  })

  it('takes no clicks when the marks are passive', () => {
    const root = show(createElement(PairMarks, { size: { width: 200, height: 100 }, marks: [row] }))
    expect(root.findAllByType('button')).toHaveLength(0)
  })
})

describe('choosing and accepting a camera', () => {
  const camera = { bearing: 12.34, pitch: -2, roll: 0, hfov: 61 }
  const card = (inUse: boolean, onUse = vi.fn()) =>
    show(
      createElement(CandidateCard, {
        label: 'View 1',
        inUse,
        size: { width: 4, height: 3 },
        picture: null,
        camera,
        facts: ['9 of 12 samples agree'],
        onUse,
      }),
    )

  it('uses a view only when asked', () => {
    const onUse = vi.fn()
    const root = card(false, onUse)
    expect(words(root)).toContain('12.3° · pitch −2.0° · roll +0.0° · 61° lens9 of 12 samples agree')
    expect(onUse).not.toHaveBeenCalled()
    act(() => named(root, 'Use view 1').props.onClick())
    expect(onUse).toHaveBeenCalledOnce()
  })

  it('says which view is in use', () => {
    const root = card(true)
    expect(named(root, 'View 1, in use')).toBeTruthy()
    expect(named(root, 'Use view 1').props.disabled).toBe(true)
  })

  it('offers the accepted camera back only after it moved', () => {
    const onRestore = vi.fn()
    const kept = show(createElement(AcceptedCamera, { state: 'accepted', onRestore }))
    expect(kept.findAllByType('button')).toHaveLength(0)
    act(() => renderer?.unmount())
    const moved = show(createElement(AcceptedCamera, { state: 'lapsed', onRestore }))
    act(() => button(moved, 'Put the accepted camera back').props.onClick())
    expect(onRestore).toHaveBeenCalledOnce()
  })
})

describe('the row of photos', () => {
  it('names each photo, marks the open one and opens another', () => {
    const onOpen = vi.fn()
    const photos = ['a', 'b'].map((id, i) => ({
      id,
      label: `Photo ${i + 1}`,
      title: id,
      tone: 'help' as const,
      picture: null,
    }))
    const root = show(createElement(PhotoRow, { photos, activeId: 'a', onOpen }))
    expect(named(root, 'Photo 1').props['aria-pressed']).toBe(true)
    expect(named(root, 'Photo 2').props['aria-pressed']).toBe(false)
    act(() => named(root, 'Photo 2').props.onClick())
    expect(onOpen).toHaveBeenCalledWith('b')
  })
})

describe('the check sheet’s words', () => {
  it('breaks a line at the width, and leaves one long word whole', () => {
    const wrap = (text: string) => wrapWords(text, 10, (part) => part.length)
    expect(wrap('one two three four')).toEqual(['one two', 'three four'])
    expect(wrap('extraordinarily so')).toEqual(['extraordinarily', 'so'])
  })
})
