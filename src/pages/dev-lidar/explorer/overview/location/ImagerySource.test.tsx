import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import { StyledSelect } from '@/components/ui/form-field'
import { optionsFromChildren } from '@/components/ui/styled-select'
import { LidarMap } from '../../../LidarMap'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import type { Basemap } from '../../../basemaps'
import { TileMap } from '../../TileMap'
import type { Cloud } from '../../cloud'
import type { PlotTile } from '../../tileMetrics'
import { LocationInset } from './LocationInset'
import { imageryLevel } from './ImagerySource'
import { imageryOffset, surveyDateInfo, validCaptureDate } from './imageryDates'

const fake = vi.hoisted(() => ({
  on: vi.fn<(event: string, handler: () => void) => void>(),
  off: vi.fn(),
  getZoom: vi.fn(() => 16),
  project: () => ({ dist: () => 70 }),
  scrollZoom: { disable: vi.fn() },
}))
vi.mock('../../../LidarMap', () => ({
  LidarMap: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}))
vi.mock('@/components/ui/map', () => ({
  useMap: () => ({ map: fake, isLoaded: true }),
  MapMarker: () => null,
  MarkerContent: () => null,
}))
vi.mock('@/components/ui/map-layers', () => ({ MapFillLayer: () => null }))

const pairs = Array.from({ length: 16 }, (_, index) => {
  const tile = {
    tile_id: index + 1,
    tile_xmin: 402049.552375 + (index % 4) * 20,
    tile_ymin: 5693542.12155 + Math.floor(index / 4) * 20,
    n_trees: index,
  } as PlotTile
  return { fm: tile, sat: tile }
})
const publicCloud: Cloud = {
  id: '3792',
  label: 'Pre-thinning',
  size: 80,
  crs: 26911,
  sourceCount: 24348492,
  origin: [402050, 5693542],
  positions: new Float32Array([0.1, 0.7, 1, 79, 79, 14]),
  ids: new Uint32Array([0, 1]),
  source: 'fixture',
  heightRange: [1, 14],
  models: [],
  tiles: pairs,
}
const privateCloud: Cloud = {
  ...publicCloud,
  local: { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 },
}
const viewer = (basemap: Basemap, cloud?: Cloud) => (
  <TileMap
    cloud={cloud}
    pairs={pairs}
    crs={26911}
    colors={[]}
    metric="n_trees"
    mode="fm"
    selected={1}
    onSelect={vi.fn()}
    basemap={basemap}
  />
)

let view: ReturnType<typeof create>
const request = vi.fn()
const metadata = () =>
  view.root
    .findByProps({ 'data-imagery-source': '' })
    .findAllByType('p')
    .map((p) => p.children.join(''))
    .join(' ')
const map = () => view.root.findByType(LidarMap)
const choose = (value: Basemap | 'terrain') => view.root.findByType(StyledSelect).props.onChange({ target: { value } })
const zoom = (value: number) => {
  fake.getZoom.mockReturnValue(value)
  const listener = fake.on.mock.calls.filter(([event]) => event === 'moveend').at(-1)
  expect(listener).toBeDefined()
  act(() => listener![1]())
}

beforeEach(() => {
  fake.on.mockClear()
  fake.getZoom.mockReturnValue(16)
  fake.scrollZoom.disable.mockClear()
  vi.stubGlobal('window', withWindowTimers({ setTimeout, clearTimeout }))
  vi.stubGlobal('fetch', request.mockReset())
})
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('requests one WGS84 plot centre only on satellite opt-in and selects the correct source per zoom', async () => {
  const scene = { NICE_DESC: 'Survey image', SRC_DATE: 20220408, SRC_RES: 0.3, MinMapLevel: 12, MaxMapLevel: 17 }
  request.mockResolvedValue({
    ok: true,
    json: async () => ({
      features: [scene, scene, { NICE_NAME: 'Fine image', SRC_DATE: 20230231, MinMapLevel: 18 }].map((attributes) => ({
        attributes,
      })),
    }),
  })
  act(() => {
    view = create(<LocationInset cloud={publicCloud} />)
  })
  expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  act(() => choose('map'))
  await act(async () => vi.dynamicImportSettled())
  const inset = map()
  expect(inset.props).toMatchObject({ pane: 'single', basemap: 'map' })
  inset.props.onMapCreate(fake)
  expect(fake.scrollZoom.disable).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
  await act(async () => choose('satellite'))
  expect(map()).toBe(inset)
  expect(map().props.basemap).toBe('satellite')
  expect(SATELLITE_SOURCE.attribution).toContain('Esri')
  const [url, options] = request.mock.calls[0]
  expect(options).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
  const params = new URL(url).searchParams
  expect(params.get('inSR')).toBe('4326')
  const [longitude, latitude] = params.get('geometry')!.split(',').map(Number)
  expect(longitude).toBeCloseTo(-118.40705, 4)
  expect(latitude).toBeCloseTo(51.38503, 4)
  zoom(16.3)
  expect(metadata().match(/Survey image/g)).toHaveLength(1)
  expect(metadata()).toContain('2022-04-08 · 0.3 m pixels')
  expect(metadata()).toContain('729 days before LiDAR')
  expect(metadata()).toContain('LiDAR 2024-04-06 · UTC point times')
  expect(imageryLevel(16.5)).toBe(18)
  expect(imageryLevel(22)).toBe(18)
  zoom(22)
  expect(metadata()).toContain('Fine image · Date unknown')
  expect(metadata()).not.toContain('2022')
  expect(metadata()).toContain('may differ from the LiDAR survey')
  expect(metadata()).not.toContain('days before')
  zoom(3)
  expect(metadata()).toContain('Source unavailable · Date unknown')
  expect(request).toHaveBeenCalledTimes(1)
  act(() => view.update(<LocationInset cloud={privateCloud} />))
  expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  expect(options.signal.aborted).toBe(true)
})

it('restores the offline inset after map failure and allows a different provider to retry', async () => {
  request.mockRejectedValue(new Error('Offline'))
  act(() => {
    view = create(<LocationInset cloud={publicCloud} />)
  })
  act(() => choose('map'))
  await act(async () => vi.dynamicImportSettled())
  act(() => map().props.onCreateError(new Error('WebGL unavailable')))
  expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  expect(view.root.findAllByProps({ 'data-location-grid': '' })).toHaveLength(1)
  expect(request).not.toHaveBeenCalled()
  await act(async () => choose('satellite'))
  expect(map().props.basemap).toBe('satellite')
  expect(view.root.findAllByProps({ 'data-location-grid': '' })).toHaveLength(0)
  expect(request).toHaveBeenCalledOnce()
})

it('uses acquisition dates instead of archive releases, including the post-thinning GPS date', () => {
  expect(surveyDateInfo({ ...publicCloud, id: '3793' })).toEqual({ date: '2025-05-10', source: 'UTC point times' })
  expect(surveyDateInfo({ ...publicCloud, id: 'nazko', crs: 3005 })?.date).toBe('2024-10-05')
  expect(surveyDateInfo({ ...publicCloud, id: '1-19', crs: 3157 })?.date).toBe('2024-07-13')
  expect(surveyDateInfo(privateCloud)).toBeNull()
  expect(imageryOffset('2023-08-16', '2024-10-05')).toBe('416 days before LiDAR')
  expect(imageryOffset('2025-05-10', '2024-04-06')).toBe('399 days after LiDAR')
  expect(imageryOffset('2024-02-29', '2024-03-01')).toBe('1 day before LiDAR')
  expect(imageryOffset('2024-03-11', '2024-03-10')).toBe('1 day after LiDAR')
  expect(imageryOffset('2024-02-29', '2024-02-29')).toBe('Same date as LiDAR')
  for (const date of [null, '2024-02-30', '2023-02-29', '2024-1-05', '2024-04-06T00:00Z', '9999-01-01']) {
    expect(validCaptureDate(date)).toBe(false)
    expect(imageryOffset(date, '2024-03-11')).toBeNull()
    expect(imageryOffset('2024-03-11', date)).toBeNull()
  }
})

it('withholds online maps for private or mismatched grids, tolerates missing metadata and retries a failed map', async () => {
  request.mockRejectedValue(new Error('Offline'))
  act(() => {
    view = create(viewer('satellite'))
  })
  expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  for (const cloud of [privateCloud, { ...publicCloud, id: 'local' }, { ...publicCloud, tiles: [...pairs] }]) {
    act(() => view.update(viewer('satellite', cloud)))
    expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  }
  act(() => view.update(viewer('none', publicCloud)))
  act(() => view.update(viewer('map', publicCloud)))
  await act(async () => vi.dynamicImportSettled())
  const tiles = map()
  expect(tiles.props).toMatchObject({ pane: 'single', basemap: 'map' })
  expect(request).not.toHaveBeenCalled()
  await act(async () => {
    view.update(viewer('satellite', publicCloud))
    await vi.dynamicImportSettled()
  })
  expect(map()).toBe(tiles)
  expect(map().props.basemap).toBe('satellite')
  zoom(18)
  expect(request).toHaveBeenCalledTimes(1)
  expect(metadata()).toContain('Source unavailable · Date unknown')
  act(() => map().props.onCreateError(new Error('WebGL unavailable')))
  expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  expect(view.root.findAllByProps({ 'data-tile-id': 1 })).toHaveLength(1)
  await act(async () => view.update(viewer('map', publicCloud)))
  expect(map().props.basemap).toBe('map')
  expect(request).toHaveBeenCalledTimes(1)
})

it('keeps estimated terrain offline and hides it for height-normalized surveys', () => {
  const core: Cloud = {
    ...publicCloud,
    id: '1-19',
    crs: 3157,
    elevation: new Float64Array([612, 623]),
    tiles: undefined,
  }
  act(() => {
    view = create(<LocationInset cloud={core} />)
  })
  act(() => choose('terrain'))
  expect(view.root.findAllByType('span').some((el) => el.children.includes('Ground elevation'))).toBe(true)
  expect(view.root.findAllByType(LidarMap)).toHaveLength(0)
  act(() => view.update(<LocationInset cloud={publicCloud} />))
  expect(
    optionsFromChildren(view.root.findByType(StyledSelect).props.children).some((o) => o.value === 'terrain'),
  ).toBe(false)
  expect(request).not.toHaveBeenCalled()
})
