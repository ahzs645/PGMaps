import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { ModelScene, Vehicle } from './modelLayers'
import TwinModels from './TwinModels'

const { map, overlay } = vi.hoisted(() => {
  const center = () => ({ lng: -121, lat: 49 })
  return {
    map: {
      getZoom: () => 10,
      getCenter: center,
      getBounds: () => ({ getWest: () => -122, getEast: () => -120, getNorthWest: center, getSouthEast: center }),
      isMoving: () => false,
      queryTerrainElevation: () => 100,
      on: vi.fn(),
      off: vi.fn(),
    },
    overlay: { current: { setProps: vi.fn() } },
  }
})

vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map, isLoaded: true }) }))
vi.mock('@/components/ui/map-deck', () => ({ useDeckOverlay: () => overlay }))
vi.mock('./modelLayers', () => ({
  staticLayers: () => [],
  vehicleLayers: (_map: unknown, vehicles: Vehicle[]) => vehicles,
}))

it('keeps reports current without tweening when paused or redrawing a covered or unchanged map', () => {
  const frame = vi.fn(() => 91)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', frame)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  vi.stubGlobal('document', { hidden: false })
  const scene = { site: { lines: [] } } as unknown as ModelScene
  const drone = (lng: number): Vehicle => ({ id: 'survey', kind: 'drone', point: [lng, 49], bearing: 0 })
  const draw = (lng: number, animate = false, hidden = false) => (
    <TwinModels scene={scene} vehicles={[drone(lng)]} trees={false} flying={false} hidden={hidden} animate={animate} />
  )
  const submit = overlay.current.setProps
  let view!: ReactTestRenderer
  try {
    act(() => {
      view = create(draw(-121))
    })
    act(() => view.update(draw(-121)))
    expect(submit).toHaveBeenCalledTimes(1)
    act(() => view.update(draw(-121.001)))
    expect(submit).toHaveBeenLastCalledWith({ layers: [drone(-121.001)] })
    expect(frame).not.toHaveBeenCalled()

    act(() => view.update(draw(-121.002, true)))
    expect(frame).toHaveBeenCalledTimes(1)
    act(() => view.update(draw(-121.002)))
    expect(cancel).toHaveBeenCalledWith(91)
    expect(submit).toHaveBeenLastCalledWith({ layers: [drone(-121.002)] })

    submit.mockClear()
    act(() => view.update(draw(-121.003, true, true)))
    expect(map.off).toHaveBeenCalledWith('idle', expect.any(Function))
    act(() => view.update(draw(-121.004, true, true)))
    expect(submit).not.toHaveBeenCalled()
    act(() => view.update(draw(-121.004, true)))
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenLastCalledWith({ layers: [drone(-121.004)] })
    expect(frame).toHaveBeenCalledTimes(1)
  } finally {
    act(() => view?.unmount())
    vi.unstubAllGlobals()
  }
})
