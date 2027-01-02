import { useState, type ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import type { Cloud } from '../../cloud'
import { useSceneExtras, type SceneExtras } from '../../extras/useSceneExtras'
import type { SurveyRasters } from '../../rasters/products'
import { useRasterStack, type RasterStack } from '../../rasters/useRasterStack'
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
  const onRow = vi.fn()
  const onTool = vi.fn()
  function Host() {
    const c = useScene(data, hash)
    const extras = useSceneExtras(data, hash)
    const [wanted, setWanted] = useState(false)
    const rasters = useRasterStack(data, '', wanted)
    return <QuickToolbar c={c} grids={{ rasters, extras, onRow, onOpen: () => setWanted(true) }} onTool={onTool} />
  }
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(<Host />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  const find = (name: string) => root.findAllByType(ActionMenu).find((m) => m.props.label === name)
  const items = (name: string): ActionMenuItem[] => find(name)?.props.items ?? []
  const menu = (name: string) => items(name).flatMap((item) => ('onSelect' in item ? [item.label] : []))
  const entry = (name: string, label: string) => {
    const item = items(name).find((item) => 'label' in item && item.label === label)
    if (!item || !('onSelect' in item)) throw Error('Missing menu option ' + label)
    return item
  }
  const choose = (name: string, label: string) => act(entry(name, label).onSelect)
  const openRasters = () => act(() => find('Raster')!.props.onOpenChange(true))
  const controller = () => root.findByType(QuickToolbar).props.c as SceneController
  const grids = () => root.findByType(QuickToolbar).props.grids as { rasters: RasterStack; extras: SceneExtras }
  return { menu, entry, onRow, onTool, choose, openRasters, controller, grids, state: () => controller().s, root }
}

it('turns each survey grid on and off beside the returns and opens its settings in Layers', () => {
  const { menu, entry, choose, openRasters, controller, grids, onRow } = render(survey, '#el=-90&h=1,2')
  // Nothing is gridded until the menu asks for it.
  expect(grids().rasters.ready).toBe(false)
  openRasters()
  expect(menu('Raster')).toEqual(
    expect.arrayContaining([
      'CHM · source canopy',
      'DSM · source surface',
      'DTM · ground residual',
      'Voxels',
      'Surface',
    ]),
  )
  const filtered = controller().selection
  choose('Raster', 'DTM · ground residual')
  choose('Raster', 'CHM · source canopy')
  expect(onRow).toHaveBeenLastCalledWith('rasters')
  expect(entry('Raster', 'DTM · ground residual')).toMatchObject({ checked: true })
  expect(entry('Raster', 'DSM · source surface')).toMatchObject({ checked: false })
  expect(controller().camera.elevation).toBeGreaterThan(0)
  expect(controller().pointsShown).toBe(true)
  expect(controller().selection).toBe(filtered)
  onRow.mockClear()
  choose('Raster', 'DTM · ground residual')
  expect(
    grids()
      .rasters.sheets.filter((sheet) => sheet.visible)
      .map((sheet) => sheet.id),
  ).toEqual(['chm-source'])
  expect(onRow).not.toHaveBeenCalled()
})

it('adds the grids of the filtered returns as layers', () => {
  const { choose, controller, onRow } = render(cloud)
  choose('Raster', 'Voxels')
  expect(controller().shownKinds).toEqual(['points', 'voxels'])
  expect(onRow).toHaveBeenLastCalledWith('voxels')
  choose('Raster', 'Voxels')
  expect(controller().shownKinds).toEqual(['points'])
})

it('explains the source measurements and turns on the exact grid from the guide', () => {
  const { choose, openRasters, grids, root } = render(survey)
  openRasters()
  choose('Raster', 'About survey products')
  const info = root.findByType(ProductGuide)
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
  expect(grids().rasters.sheets.find((sheet) => sheet.id === 'chm-source')?.visible).toBe(true)
})

it('offers tools with one card at a time, and brings the returns back to measure them', () => {
  const { menu, choose, controller, onTool } = render(survey, '#sheet=rgb&noPoints=1')
  expect(menu('Tools')).toEqual([
    'Measure',
    'Clip box',
    'Find trees',
    'Cross-section',
    'Plot boundaries',
    'Notes and tour',
  ])
  choose('Tools', 'Cross-section')
  expect(onTool).toHaveBeenLastCalledWith('section')
  choose('Tools', 'Measure')
  expect(controller().card).toBe('measure')
  expect(controller().measure.state).toMatchObject({ mode: 'drawing', shape: 'line', points: [] })
  expect(controller().pointsShown).toBe(true)
  choose('Tools', 'Clip box')
  expect(controller().card).toBe('clip')
  expect(controller().measure.state.mode).toBe('idle')
  expect(controller().s.filters.box).toMatchObject({ keep: 'inside' })
  choose('Tools', 'Clip box')
  expect(controller().card).toBeNull()
  // The box is a filter. It stays when its card is put away.
  expect(controller().s.filters.box).not.toBeNull()
})

it('restores a hidden attribute in both compact and desktop menus without clearing its colour or filter limits', () => {
  const { state, choose, controller } = render(survey, '#color=intensity&scale=10,32&mask=6,39')
  for (const label of ['Point attributes', 'Show points by colour']) {
    act(() => controller().toggleLayer('points'))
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
  expect(menu('Raster')).not.toContain('Source voxels · 0.5 m')
})

it('keeps a local absolute-Z file on its own fields and grids', () => {
  const { menu } = render({
    ...cloud,
    id: 'local',
    models: [{ id: 'source', label: 'Input', instance: Int32Array.of(-1, -1) }],
    elevation: Float64Array.of(501, 504),
    local: { normalized: false, originZ: 500, segments: false, format: 0, withheld: 0 },
  })
  expect(menu('Segments by model')).toHaveLength(0)
  expect(menu('Species')).toHaveLength(0)
  expect(menu('Raster')).toEqual(['Voxels', 'Surface'])
})
