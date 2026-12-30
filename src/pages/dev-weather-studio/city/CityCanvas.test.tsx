import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { PerspectiveCamera, Vector3 } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { CityCanvas } from './CityCanvas'
import * as district from './districtRenderer'
import { DEFAULT_SCENARIO, type CityFrame, type CityRenderer } from './scenario'

it('moves the target in screen directions while preserving orbit angle and zoom', () => {
  const camera = new PerspectiveCamera()
  const target = new Vector3()
  camera.position.set(0, 600, 800)
  district.moveCamera(camera, target, 'right', true)
  district.moveCamera(camera, target, 'up', true)
  expect(target.toArray()).toEqual([25, 0, -25])
  expect(camera.position.clone().sub(target).toArray()).toEqual([0, 600, 800])
  // Looking west at the closest zoom, right moves north and up moves west.
  camera.position.set(80, 60, 0).add(target)
  district.moveCamera(camera, target, 'right', true)
  district.moveCamera(camera, target, 'up', true)
  expect(target.toArray()).toEqual([22.5, 0, -27.5])
  district.moveCamera(camera, target, 'up')
  expect(target.toArray()).toEqual([22.5, 0, -27.5])
  expect(camera.position.y).toBeGreaterThan(60)
  expect(camera.position.distanceTo(target)).toBeCloseTo(100)
})

let view: ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('reserves Shift plus arrows for panning and leaves Escape to the page during presentation', () => {
  const renderer: CityRenderer = {
    render: vi.fn(),
    resize: vi.fn(),
    move: vi.fn(),
    pick: vi.fn(() => [10, 20] as [number, number]),
    dispose: vi.fn(),
  }
  vi.spyOn(district, 'createDistrict').mockReturnValue(renderer)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const canvas = Object.assign(new EventTarget(), { clientWidth: 640, clientHeight: 400, getContext: () => ({}) })
  const frame: CityFrame = {
    scenario: { ...DEFAULT_SCENARIO, mode: 'quake' },
    simulation: { mode: 'quake' },
    time: 1,
    night: false,
    probe: null,
    showField: true,
  }
  const empty = new Float32Array()
  const props = {
    frame,
    grid: { elevation: empty, buildings: empty, water: new Uint8Array() },
    site: {
      location: { name: 'Test', lng: 0, lat: 0 },
      terrain: { elevation: empty, resolution: 1, credit: '' },
      features: { buildings: [], roads: [], water: [], parks: [], credit: '' },
    },
    plan: false,
    onCanvas: vi.fn(),
    onPick: vi.fn(),
    onPlan: vi.fn(),
    onError: vi.fn(),
  }
  act(() => {
    view = create(<CityCanvas {...props} presenting={false} />, { createNodeMock: () => canvas })
  })
  const node = view.root.findByType('canvas')
  expect(view.root.findByProps({ id: node.props['aria-describedby'] }).children.join('')).toContain('Shift')
  const press = (key: string, shiftKey = false) => {
    const preventDefault = vi.fn()
    act(() => node.props.onKeyDown({ key, shiftKey, preventDefault }))
    return preventDefault
  }
  press('ArrowLeft')
  press('ArrowRight', true)
  press('+', true)
  expect(renderer.move).toHaveBeenCalledWith('left', false)
  expect(renderer.move).toHaveBeenCalledWith('right', true)
  expect(renderer.move).toHaveBeenCalledWith('in', false)
  press('Enter')
  expect(renderer.pick).toHaveBeenCalledWith(320, 200)
  expect(props.onPick).toHaveBeenCalledWith([10, 20])
  expect(press('Escape')).not.toHaveBeenCalled()
  act(() => view.update(<CityCanvas {...props} presenting />))
  expect(press('Escape')).not.toHaveBeenCalled()
  press('Enter')
  expect(props.onPick).toHaveBeenCalledTimes(1)
})
