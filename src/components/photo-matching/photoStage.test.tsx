import { createElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FIT_VIEW } from '@/components/ui/zoomPanView'
import type { PhotoComparisonState } from './PhotoComparison'
import { PhotoStage } from './PhotoStage'
import type { PhotoScene } from './photoScene'

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/hooks/useElementSize', () => ({ useElementSize: () => ({ width: 400, height: 300 }) }))

let renderer: ReactTestRenderer | undefined
afterEach(() => {
  act(() => renderer?.unmount())
  renderer = undefined
})
const camera = {
  lng: -122.81,
  lat: 53.89,
  altitudeMeters: 760,
  eyeHeightMeters: 1.6,
  bearing: 90,
  pitch: 0,
  roll: 0,
  vfov: 50,
  width: 400,
  height: 300,
  focalPx: 322,
  k1: 0,
  k2: 0,
}
const comparison = {
  zoomView: FIT_VIEW,
  setZoomView: vi.fn(),
  zoomed: false,
  photoStyle: undefined,
  layerStyle: () => ({}),
  bindings: () => ({}),
} as unknown as PhotoComparisonState
function show(scene: Partial<PhotoScene>) {
  const turn = vi.fn()
  act(() => {
    renderer = create(
      createElement(PhotoStage, {
        photo: 'photo',
        size: camera,
        scene: { view: 'model', live: false, camera, turn, ...scene },
        mode: 'blend',
        comparison,
        label: 'photo',
      }),
    )
  })
  return { root: renderer!.root, turn }
}
const area = (root: ReactTestInstance) =>
  root.find((node) => node.type === 'div' && !!node.props.onLostPointerCapture && !!node.props.onPointerDown)
const event = (clientX: number, more = {}) => ({
  clientX,
  clientY: 150,
  pointerId: 1,
  pointerType: 'touch',
  isPrimary: true,
  button: 0,
  shiftKey: false,
  currentTarget: {
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
  },
  ...more,
})
function drag(root: ReactTestInstance, more = {}) {
  act(() => area(root).props.onPointerDown(event(100, more)))
  act(() => area(root).props.onPointerMove(event(180, more)))
  act(() => area(root).props.onPointerUp(event(180, more)))
}
const turnButton = (root: ReactTestInstance) =>
  root.findAll((node) => node.type === 'button' && node.props['aria-pressed'] !== undefined)

describe('turning the camera with a finger', () => {
  it('waits for Turn where a drag is kept', () => {
    const { root, turn } = show({ askOnTouch: true })
    drag(root)
    expect(turn).not.toHaveBeenCalled()
    act(() => turnButton(root)[0].props.onClick())
    drag(root)
    expect(turn).toHaveBeenCalledTimes(1)
  })
  it('does not ask a mouse', () => {
    const { root, turn } = show({ askOnTouch: true })
    drag(root, { pointerType: 'mouse' })
    expect(turn).toHaveBeenCalledTimes(1)
  })
  it('turns at once where nothing is kept, and has no button for it', () => {
    const { root, turn } = show({})
    expect(turnButton(root)).toHaveLength(0)
    drag(root)
    expect(turn).toHaveBeenCalledTimes(1)
  })
  it('leaves two fingers to the zoom', () => {
    const { root, turn } = show({})
    act(() => area(root).props.onPointerDown(event(100)))
    act(() => area(root).props.onPointerDown(event(200, { pointerId: 2, isPrimary: false })))
    act(() => area(root).props.onPointerUp(event(180)))
    expect(turn).not.toHaveBeenCalled()
  })
})
