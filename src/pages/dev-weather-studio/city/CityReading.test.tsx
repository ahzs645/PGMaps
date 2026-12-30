import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { cityAnnouncement, CityReading } from './CityReading'
import { cellAt, cityGrid } from './grid'
import { citySway } from './quake'
import { DEFAULT_SCENARIO, type CityFrame } from './scenario'
import { CITY_N, type CityBuilding, type CityPoint, type CitySite } from './types'

let view: ReactTestRenderer
afterEach(() => act(() => view?.unmount()))

function square(size: number, x = 0, y = 0): CityPoint[] {
  return [
    [x - size, y - size],
    [x + size, y - size],
    [x + size, y + size],
    [x - size, y + size],
  ]
}

function mount(buildings: CityBuilding[] = []) {
  const elevation = new Float32Array((CITY_N + 1) ** 2).fill(620)
  elevation[((CITY_N + 1) ** 2 - 1) / 2] = 628
  const site: CitySite = {
    location: { name: 'Test site', lng: 0, lat: 0 },
    features: { buildings, roads: [], water: [], parks: [], credit: '' },
    terrain: { elevation, credit: '', resolution: 20 },
  }
  const grid = cityGrid(site)
  const cell = cellAt(0, 0)
  const wind = { east: new Float32Array(CITY_N ** 2), north: new Float32Array(CITY_N ** 2) }
  wind.east[cell] = 0.75
  wind.north[cell] = -1
  const frame: CityFrame = {
    probe: [0, 0],
    scenario: { ...DEFAULT_SCENARIO, speed: 40 },
    simulation: { mode: 'wind', wind, paths: [] },
    night: false,
    showField: true,
    time: 0,
  }
  const onClear = vi.fn()
  const element = () => <CityReading {...{ site, grid, frame, onClear }} />
  act(() => {
    view = create(element())
  })
  function read(update: Partial<CityFrame> = {}) {
    Object.assign(frame, update)
    act(() => view.update(element()))
    if (!view.toJSON()) return ''
    return view.root
      .findAll((node) => node.type === 'p' || node.type === 'h4')
      .map((node) => node.children.join(''))
      .join('\n')
  }
  return { site, grid, frame, cell, onClear, read }
}

it('announces the inspected location and values at the requested instant without reading subsequent ticks', () => {
  const { site, grid, frame, read } = mount()
  const snapshot = cityAnnouncement(grid, site, frame, [0, 0])
  for (const line of read().split('\n')) expect(snapshot).toContain(line)
  expect(snapshot).toContain('At centre')
  read({ time: 1.8, scenario: { ...frame.scenario, speed: 0 } })
  expect(snapshot).toContain('Wind · 50 km/h')
  const next = cityAnnouncement(grid, site, frame, [45, -25])
  expect(next).toContain('45 m east, 25 m south of centre')
  expect(next).toContain('1.8 s')
  expect(next).toContain('Calm')
  expect(cityAnnouncement(grid, site, frame, null)).toContain('Press Home')
})

it('clears the reading with an accessible button and hides absent or invalid picks', () => {
  const { onClear, read } = mount()
  const close = view.root.findByType('button')
  expect(close.props['aria-label']).toBe('Clear city reading')
  act(() => close.props.onClick())
  expect(onClear).toHaveBeenCalledOnce()
  expect(read({ probe: null })).toBe('')
  expect(read({ probe: [520, -500] })).toBe('')
  expect(read({ probe: [0, NaN] })).toBe('')
})

it('uses the selected ground elevation and the displayed cell wind, including its meteorological origin', () => {
  const { read, frame } = mount()
  const wind = read()
  expect(wind).toContain('Ground elevation · 628 m')
  expect(wind).toContain('Wind · 50 km/h')
  expect(wind).toContain('From NW 323° · 7.8 m cell')
  const still = read({ scenario: { ...frame.scenario, speed: 0 } })
  expect(still).toContain('Calm')
  expect(still).not.toContain('From')
  const changed = read({ scenario: { ...frame.scenario, mode: 'rain' } })
  expect(changed).not.toContain('km/h')
  expect(changed).toContain('Updating simulation')
})

it('selects the tallest matching part, excludes a courtyard and distinguishes estimated and mapped heights', () => {
  const { read } = mount([
    { rings: [square(40), square(10)], height: 70, estimated: false, name: 'Outer wall' },
    { rings: [square(7)], height: 30, baseHeight: 12, estimated: true, name: 'Top floor' },
    { rings: [square(9)], height: 12, estimated: false, name: 'Podium' },
  ])
  const roof = read()
  expect(roof).toContain('Top floor')
  expect(roof).toContain('Roof 30 m above ground')
  expect(roof).toContain('Estimated from map data')
  expect(roof).not.toContain('km/h')
  const wall = read({ probe: [12, 12] })
  expect(wall).toContain('Outer wall')
  expect(wall).toContain('Mapped height · unverified')
})

it('does not attach a small neighbouring building to a blocked street pick or report a false calm', () => {
  const { read, grid, cell } = mount([{ rings: [square(1, 4, -4)], height: 15, estimated: true }])
  expect(grid.buildings[cell]).toBe(15)
  expect(read()).toContain('No roof here · cell blocked')
  expect(read()).not.toMatch(/above ground|km\/h|Calm/)
  expect(read({ probe: [4, -4] })).toContain('Roof 15 m above ground')
})

it('uses the current runoff minute and never presents mapped water or a blocked cell as dry', () => {
  const { grid, frame, cell, read } = mount()
  const frames = [0, 12.34].map((depth) => ({
    depth: new Float32Array(CITY_N ** 2).fill(depth),
    peak: depth,
    rainfall: 0,
    lost: 0,
    stored: 0,
    outflow: 0,
  }))
  const rain = read({ simulation: { mode: 'rain', frames }, scenario: { ...frame.scenario, mode: 'rain' }, time: 1.9 })
  expect(rain).toContain('Surface depth · 12.3 mm')
  expect(rain).toContain('Minute 1')
  expect(read({ time: 0 })).toContain('Surface depth · 0 mm')
  grid.water[cell] = 1
  expect(read()).toContain('Depth unavailable')
  grid.buildings[cell] = 20
  expect(read()).toContain('No ground depth reading')
  expect(read()).not.toContain('0 mm')
})

it('recomputes the animated roof offset at the same footprint centre as the renderer', () => {
  const { read, frame } = mount([{ rings: [square(20, 10, 0)], height: 30, estimated: false }])
  const scenario = { ...frame.scenario, mode: 'quake' as const, bearing: 90, strength: 0.7 }
  const early = read({ scenario, simulation: { mode: 'quake' } })
  expect(early).toContain('Simulated S arrival · 2.02 s')
  expect(early).toContain('Sway ×50 · 0.00 m')
  const offset = citySway(10, 0, 30, 90, 0.7, 7.153)
  expect(Math.abs(offset)).toBeGreaterThan(0.005)
  expect(read({ time: 7.153 })).toContain(
    'Sway ×50 · ' + Math.abs(offset).toFixed(2) + ' m ' + (offset > 0 ? 'S 180°' : 'N 0°'),
  )
  const ground = read({ probe: [250, 0] })
  expect(ground).toContain('Simulated S arrival · 2.50 s')
  expect(ground).not.toContain('Sway')
})

it('uses the hit façade even at rounded edges or under a taller roof', () => {
  const { read } = mount([
    { rings: [square(6)], height: 10, estimated: false, name: 'Lower podium' },
    { rings: [square(6)], height: 35, baseHeight: 10, estimated: true, name: 'Tower' },
  ])
  expect(read({ probe: [6.000002, 0, 0] })).toContain('Lower podium')
  expect(read({ probe: [0, 0, 0] })).toContain('Lower podium')
  expect(read({ probe: [0, 0, 1] })).toContain('Tower')
  expect(read({ probe: [0, 0, -1] })).toContain('Ground point')
  expect(read({ probe: [0, 0] })).toContain('Tower')
})
