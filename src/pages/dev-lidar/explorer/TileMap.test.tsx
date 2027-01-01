import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { Basemap } from '../basemaps'
import type { Cloud } from './cloud'
import type { PlotTile } from './tileMetrics'
import { TileMap } from './TileMap'

const imported = vi.hoisted(() => vi.fn())
vi.mock('../LidarMap', () => {
  imported()
  return {
    LidarMap: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  }
})
vi.mock('@/components/ui/map', () => ({
  useMap: () => ({ map: null, isLoaded: false }),
  MapMarker: () => null,
  MarkerContent: () => null,
}))
vi.mock('@/components/ui/map-layers', () => ({ MapFillLayer: () => null }))

afterEach(() => vi.unstubAllGlobals())

it('defers the map module until a public grid opts in, retaining keyboard selection through a timeout', async () => {
  const pairs = Array.from({ length: 16 }, (_, i) => {
    const tile = {
      tile_id: i + 1,
      tile_xmin: 402050 + (i % 4) * 20,
      tile_ymin: 5693542 + Math.floor(i / 4) * 20,
      n_trees: i,
    } as PlotTile
    return { fm: tile, sat: tile }
  })
  const plot: Cloud = {
    id: '3792',
    crs: 26911,
    label: 'Fixture',
    source: 'fixture',
    size: 80,
    sourceCount: 1,
    origin: [402050, 5693542],
    positions: Float32Array.of(5, 4, 3),
    heightRange: [3, 3],
    ids: Uint32Array.of(0),
    models: [],
    tiles: pairs,
  }
  const onSelect = vi.fn()
  const viewer = (basemap: Basemap, cloud?: Cloud) => (
    <TileMap
      cloud={cloud}
      pairs={pairs}
      crs={plot.crs}
      colors={[]}
      metric="n_trees"
      mode="fm"
      selected={1}
      onSelect={onSelect}
      basemap={basemap}
    />
  )
  const startTimer = vi.fn((_callback: () => void, _delay: number) => 1)
  vi.stubGlobal('window', { setTimeout: startTimer, clearTimeout: vi.fn() })
  vi.stubGlobal('fetch', vi.fn())
  let view!: ReturnType<typeof create>
  act(() => {
    view = create(viewer('none', plot))
  })
  const cells = () => view.root.findAllByProps({ role: 'button' })
  const cell = (id: number) => view.root.findByProps({ 'data-tile-id': id })
  const notice = () => view.root.findByProps({ role: 'status' }).children.join('')
  expect(cells()).toHaveLength(16)
  for (const cloud of [
    undefined,
    { ...plot, tiles: pairs.slice() },
    { ...plot, crs: 3005 },
    { ...plot, local: { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 } },
  ]) {
    act(() => view.update(viewer('satellite', cloud)))
    expect(notice()).toContain('require a public survey')
  }
  await act(async () => vi.dynamicImportSettled())
  expect(imported).not.toHaveBeenCalled()
  act(() => view.update(viewer('map', plot)))
  expect(notice()).toContain('Loading basemap')
  await act(async () => vi.dynamicImportSettled())
  expect(imported).toHaveBeenCalledOnce()
  expect(view.root.findAllByType('section')).toHaveLength(1)
  act(() => cell(1).props.onKeyDown({ key: 'Enter', preventDefault: vi.fn() }))
  expect(onSelect).toHaveBeenCalledWith(1)
  act(() => startTimer.mock.calls[0][0]())
  expect(view.root.findAllByType('section')).toHaveLength(0)
  expect(notice()).toContain('Basemap unavailable')
  expect(cells()).toHaveLength(16)
  act(() => cell(2).props.onKeyDown({ key: ' ', preventDefault: vi.fn() }))
  expect(onSelect).toHaveBeenCalledWith(2)
  expect(fetch).not.toHaveBeenCalled()
  act(() => view.unmount())
})
