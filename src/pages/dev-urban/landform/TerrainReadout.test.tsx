import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MapTooltipCard } from '@/components/ui/map-tooltip-card'
import { TerrainReadout } from './TerrainReadout'
import { exampleSurface } from './sources'

const probe = vi.hoisted(() => {
  const events = new EventTarget()
  const map = {
    isMoving: vi.fn(() => false),
    on: events.addEventListener.bind(events),
    off: events.removeEventListener.bind(events),
  }
  return { map, events }
})
vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map: probe.map, isLoaded: true }) }))

const site: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
    [
      [0.4, 0.4],
      [0.4, 0.6],
      [0.6, 0.6],
      [0.6, 0.4],
      [0.4, 0.4],
    ],
  ],
}
const height = vi.fn((_lng: number, _lat: number) => 0)
const surface = { ...exampleSurface([0, 0, 1, 1]), source: { elevationAt: height } }
let app: ReactTestRenderer
const begin = () =>
  act(() => {
    app = create(<TerrainReadout site={site} surface={surface} />)
  })
const dispatch = (type: string, lng = 0.15, lat = 0.25) =>
  act(() => {
    const e = Object.assign(new Event(type), { lngLat: { lng, lat }, point: { x: 50, y: 60 } })
    probe.events.dispatchEvent(e)
  })
const visible = () => !!app.root.findAllByType(MapTooltipCard).length

afterEach(() => {
  act(() => app.unmount())
  vi.clearAllMocks()
})

describe('Terrain readout', () => {
  it('uses source elevations on hover and tap, distinguishing zero from missing terrain', () => {
    begin()
    dispatch('mousemove')
    expect(height).toHaveBeenLastCalledWith(0.15, 0.25)
    expect(app.root.findByType('strong').children).toEqual(['0 m'])
    dispatch('mouseout')
    expect(visible()).toBe(false)
    height.mockReturnValueOnce(NaN)
    dispatch('click')
    expect(app.root.findByType('strong').children).toEqual(['No data'])
    dispatch('mouseout')
    expect(visible()).toBe(true)
    dispatch('movestart')
    expect(visible()).toBe(false)
  })
  it('skips samples during camera movement, in site holes and after the overlay closes', () => {
    begin()
    dispatch('click', 0.5, 0.5)
    dispatch('mousemove', -0.1)
    probe.map.isMoving.mockReturnValueOnce(true)
    dispatch('mousemove')
    expect(visible()).toBe(false)
    act(() => app.update(<div />))
    dispatch('click')
    expect(height).not.toHaveBeenCalled()
  })
})
