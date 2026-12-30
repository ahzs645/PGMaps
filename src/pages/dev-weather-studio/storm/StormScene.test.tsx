import { createRef } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { RadarVolume } from '../radar-volume/types'
import { DEFAULT_CAMERA } from './projection'
import { StormScene } from './StormScene'
import { DEFAULT_STORM_SETTINGS, type StormCamera, type StormCameraHandle } from './types'
import { radarCode } from './volume'

vi.mock('./scene', () => ({
  mountScene: (_: unknown, announce: (text: string) => void, setFlight: (flight: boolean) => void) => {
    let camera = DEFAULT_CAMERA
    return {
      update: vi.fn(),
      setCard: vi.fn(),
      dispose: vi.fn(),
      getCamera: () => camera,
      setCamera(next: StormCamera) {
        if (!!camera.flight !== !!next.flight) {
          announce('')
          setFlight(!!next.flight)
        }
        camera = next
      },
    }
  },
}))

it('announces flight readings on R only, including explicit repeats at a stationary camera', () => {
  const volume: RadarVolume = {
    site: 'KTLX',
    time: '2013-05-31T23:32:59Z',
    bounds: [-99, 34, -97, 36],
    bottomKm: 0,
    topKm: 20,
    width: 1,
    height: 1,
    depth: 2,
    data: Uint8Array.of(radarCode(36), radarCode(48)),
  }
  const cameraRef = createRef<StormCameraHandle>()
  let view!: ReactTestRenderer
  act(() => {
    view = create(
      <StormScene
        volume={volume}
        settings={DEFAULT_STORM_SETTINGS}
        onChange={vi.fn()}
        cameraRef={cameraRef}
        presentation
      />,
    )
  })
  try {
    const canvas = view.root.findByType('canvas')
    const report = () =>
      view.root.findByProps({ role: 'status' }).find((node) => node.type === 'span' && !node.props.role)
    function request(overrides = {}) {
      const event = { key: 'r', preventDefault: vi.fn(), ...overrides }
      act(() => canvas.props.onKeyDown(event))
      return event.preventDefault.mock.calls.length
    }
    expect(request()).toBe(0)
    act(() => cameraRef.current!.setCamera({ ...DEFAULT_CAMERA, flight: [0.5, 0.5, 0.25] }))
    expect(canvas.props['aria-keyshortcuts']).toBe('R')
    expect(request({ ctrlKey: true })).toBe(0)
    expect(request({ repeat: true })).toBe(0)
    expect(request({ key: 'R' })).toBe(1)
    const first = report()
    expect(first.children.join('')).toContain('36 dBZ')
    expect(request()).toBe(1)
    expect(report()).not.toBe(first)
    act(() => cameraRef.current!.setCamera({ ...DEFAULT_CAMERA, flight: [0.5, 0.5, 0.75] }))
    expect(report().children.join('')).toContain('36 dBZ')
    expect(request()).toBe(1)
    expect(report().children.join('')).toContain('48 dBZ')
    act(() => cameraRef.current!.setCamera(DEFAULT_CAMERA))
    expect(canvas.props['aria-keyshortcuts']).toBeUndefined()
    expect(request()).toBe(0)
  } finally {
    act(() => view.unmount())
  }
})
