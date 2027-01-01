import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import type { Cloud } from '../../cloud'
import { hydrateSourceVoxels } from '../../columns/sourceGrid'
import type { ExplorerView } from '../../ExplorerViews'
import type { SurveyRasters } from '../../rasters/products'
import { TILE_METRICS, type PlotTile } from '../../tileMetrics'
import { ProductGuide } from './ProductGuide'
import { useScene, type SceneController } from '../../useScene'
import { QuickToolbar } from './QuickToolbar'

vi.mock('@/components/ui/action-menu', () => ({ ActionMenu: () => null }))
vi.mock('@/components/ui/dialog-shell', () => ({ PanelDialog: ({ children }: { children: ReactNode }) => children }))

const cloud: Cloud = {
  id: '3792',
  label: 'Sample plot',
  origin: [0, 0],
  crs: 26911,
  size: 10,
  sourceCount: 2,
  source: 'fixture',
  ids: Uint32Array.of(0, 1),
  positions: Float32Array.of(0, 0, 1, 1, 1, 4),
  heightRange: [1, 4],
  models: [
    { id: 'first', label: 'First', instance: Int32Array.of(1, 2), species: Uint8Array.of(1, 0) },
    {
      id: 'second',
      label: 'Second',
      instance: Int32Array.of(3, 4),
      score: Float32Array.of(0.4, 0.8),
      colorId: Uint16Array.of(1, 2),
    },
    { id: 'third', label: 'Third', instance: Int32Array.of(5, 6) },
  ],
}

function grid(resolution: 0.5 | 1): Extract<SurveyRasters['dtm'], { schema: 'revelstoke-raster-v1' }> {
  const size = resolution === 1 ? 80 : 159
  const values = Array(size * size).fill(null)
  values[0] = 0
  return {
    schema: 'revelstoke-raster-v1',
    dataset: 3792,
    crs: 'EPSG:26911',
    north: 80,
    west: 0,
    resolution,
    width: size,
    height: size,
    noData: -9999,
    values,
  }
}

const survey: Cloud = {
  ...cloud,
  size: 80,
  rasters: { dtm: grid(1), dsm: grid(0.5), chm: grid(0.5) },
  rgb: Uint8Array.of(90, 0, 29, 255, 0, 0),
  intensity: Uint16Array.of(5, 40),
}

function render(data: Cloud, hash = '') {
  const open = vi.fn()
  function Host() {
    const c = useScene(data, hash)
    function changeView(view: ExplorerView) {
      open(view)
      if (view === 'surface' || view === 'points') c.updateMode(view)
    }
    return <QuickToolbar c={c} open={changeView} onStyles={vi.fn()} />
  }
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(<Host />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  const items = (name: string): ActionMenuItem[] =>
    root.findAllByType(ActionMenu).find((m) => m.props.label === name)?.props.items ?? []
  const menu = (name: string) => items(name).flatMap((item) => ('onSelect' in item ? [item.label] : []))
  const choose = (name: string, label: string) => {
    const item = items(name).find((item) => 'label' in item && item.label === label)
    if (!item || !('onSelect' in item)) throw Error('Missing menu option ' + label)
    act(item.onSelect)
  }
  const controller = () => root.findByType(QuickToolbar).props.c as SceneController
  return { menu, open, choose, controller, state: () => controller().s, root }
}

it('opens the three measured grids directly from a filtered surface and restores an above-ground angle', () => {
  const { menu, choose, controller, state, open } = render(survey, '#view=surface&el=-90&h=1,2')
  expect(menu('Raster').slice(0, 5)).toEqual([
    'Terrain model · 1 m',
    'Surface model · 0.5 m',
    'Canopy height · 0.5 m',
    'About survey products',
    'Raster layers',
  ])
  const filtered = controller().selection
  expect(filtered.rows).toHaveLength(1)
  for (const [label, key] of [
    ['Terrain model · 1 m', 'dtm'],
    ['Surface model · 0.5 m', 'dsm'],
    ['Canopy height · 0.5 m', 'chm'],
  ]) {
    choose('Raster', label)
    expect(open).toHaveBeenLastCalledWith('points')
    expect(state()).toMatchObject({ mode: 'points', sheet: key, hidePoints: true })
    expect(controller().camera.elevation).toBeGreaterThan(0)
    expect(controller().backdrop?.valid).toBe(1)
    expect(controller().selection).toBe(filtered)
  }
  choose('Raster', 'Raster layers')
  expect(open).toHaveBeenLastCalledWith('rasters')
})

it('keeps invalid, mismatched and unmeasured products out of the toolbar and guide', () => {
  const empty = grid(1)
  empty.values[0] = -9999
  const { menu } = render({
    ...survey,
    rasters: { dtm: empty, dsm: { ...grid(0.5), west: 0.5 }, chm: { ...grid(0.5), dataset: 3793 } },
  })
  expect(menu('Raster')).toEqual(['Raster layers', 'Flat height map', 'Height relief', 'Return count'])
})

it('explains the source measurements and opens the exact grid from the guide', () => {
  const { choose, controller, root } = render(survey)
  act(() => controller().setRuler([0]))
  choose('Raster', 'About survey products')
  const info = root.findByType(ProductGuide)
  expect(info.findAllByType('button')).toHaveLength(4)
  const descriptions = info
    .findAllByType('button')
    .slice(0, 3)
    .map((button) => {
      const id = button.props['aria-describedby']
      expect(id).toBeTruthy()
      return button.findByProps({ id }).children.join('')
    })
  expect(descriptions[0]).toContain('ground residuals')
  expect(descriptions[2]).toContain('159 × 159 cells')
  act(() => info.findByProps({ 'aria-label': 'Open Canopy height · 0.5 m' }).props.onClick())
  expect(root.findAllByType(ProductGuide)).toHaveLength(0)
  expect(controller().s).toMatchObject({ sheet: 'chm', hidePoints: true })
  expect(controller().ruler).toBeNull()
})

it('links the measured voxel and tile products to their full workspaces, separate from filtered grids', () => {
  const voxels = hydrateSourceVoxels(
    {
      metric: 'point_count',
      voxel_size_m: [0.5, 0.5, 0.5],
      grid: { width: 159, height: 159, transform: [0, 0.5, 0, 80, 0, -0.5] },
      band_count: 9,
      height_reference: 'metres above DTM',
      domain_cells: { valid: 159 * 159, excluded: 0, invalid_dtm: 0 },
      point_accounting: { read: 2, nonfinite: 0, excluded_domain: 0, invalid_dtm: 0, negative_height: 0, included: 2 },
      occupied_voxels: 2,
      nodata: 4294967295,
      validity_mask: {},
      noise_mask_applied_to_counts: false,
    },
    [0, 1, 5, 1],
  )
  const tiles = Array.from({ length: 16 }, (_, i) => {
    const fm = {
      ...Object.fromEntries(TILE_METRICS.map(({ key }) => [key, null])),
      tile_id: i + 1,
      tile_xmin: (i % 4) * 20,
      tile_ymin: Math.floor(i / 4) * 20,
      edge_tile: ![5, 6, 9, 10].includes(i),
    } as PlotTile
    return { fm, sat: fm }
  })
  const { menu, choose, open, root } = render({ ...survey, voxels, tiles })
  expect(menu('Raster').slice(3, 5)).toEqual(['Source voxels', 'Tile metrics'])
  choose('Raster', 'Source voxels')
  expect(open).toHaveBeenLastCalledWith('counts')
  choose('Raster', 'About survey products')
  const info = root.findByType(ProductGuide)
  expect(info.props.actions[3].detail).toContain('2 occupied cubes with 0.5 m sides')
  expect(info.props.actions[4].detail).toContain('16 squares of 20 m')
  act(() => info.findByProps({ 'aria-label': 'Open Tile metrics' }).props.onClick())
  expect(open).toHaveBeenLastCalledWith('tiles')
})

it.each([
  ['height', 'Height above ground'],
  ['rgb', 'True colour (RGB)'],
])('restores an active %s control while keeping its sheet', (key, title) => {
  const { root, state, choose, menu } = render(survey, '#color=' + key + '&h=1,2')
  choose('Raster', 'Terrain model · 1 m')
  const button = () => root.findAllByType('button').find((b) => b.props.title === title)!
  expect(button().props['aria-pressed']).toBe(false)
  expect(menu('Palette · ' + state().ramp)).toContain('Reverse colours')
  expect(menu('Palette · ' + state().ramp)).not.toContain('Adjust colour range')
  act(() => button().props.onClick())
  expect(button().props['aria-pressed']).toBe(true)
  expect(state()).toMatchObject({ attribute: key, hidePoints: false, sheet: 'dtm', filters: { height: [1, 2] } })
})

it('restores the active attribute in both compact and desktop menus without clearing its colour or filter limits', () => {
  const { state, choose } = render(survey, '#color=intensity&scale=10,32&mask=6,39')
  for (const label of ['Point attributes', 'Show points by colour']) {
    choose('Raster', 'Canopy height · 0.5 m')
    choose(label, 'Intensity')
    expect(state()).toMatchObject({
      attribute: 'intensity',
      hidePoints: false,
      scale: [10, 32],
      filters: { field: [6, 39] },
    })
  }
})

it('switches to the model owning the selected field and only compares the first pair', () => {
  const { menu, choose, state } = render(cloud)
  expect(menu('Species')).toEqual(['First · species IDs'])
  choose('Segments by model', 'Second · colour groups')
  expect(state()).toMatchObject({ model: 'second', attribute: 'colorId' })
  choose('Segments by model', 'Second · score')
  expect(state()).toMatchObject({ model: 'second', attribute: 'score' })
  choose('Species', 'First · species IDs')
  expect(state()).toMatchObject({ model: 'first', attribute: 'species' })
  choose('Segments by model', 'Third · segments')
  choose('Segments by model', 'Assignment status')
  expect(state()).toMatchObject({ model: 'first', attribute: 'agreement' })
  expect(menu('Raster')).toContain('Raster layers')
  expect(menu('Raster')).not.toContain('Tile metrics')
})

it('keeps a local absolute-Z file on its own fields and derives grids from it', () => {
  const { menu, choose, state, open } = render({
    ...cloud,
    id: 'local',
    models: [{ id: 'source', label: 'Input', instance: Int32Array.of(-1, -1) }],
    elevation: Float64Array.of(501, 504),
    local: { normalized: false, originZ: 500, segments: false, format: 0, withheld: 0 },
  })
  expect(menu('Segments by model')).toHaveLength(0)
  expect(menu('Species')).toHaveLength(0)
  expect(menu('Raster')).toEqual(['Flat elevation map', 'Elevation relief', 'Return count'])
  choose('Raster', 'Flat elevation map')
  expect(open).toHaveBeenCalledWith('surface')
  expect(state()).toMatchObject({ mode: 'surface', surface: 'elevation', flat: true })
  choose('Surface field · Maximum elevation', 'Relief')
  expect(state().flat).toBe(false)
  choose('Surface field · Maximum elevation', 'Return count')
  expect(menu('Surface field · Return count')).not.toContain('Relief')
})
