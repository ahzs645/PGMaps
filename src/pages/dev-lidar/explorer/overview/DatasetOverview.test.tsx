import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { CopyButton } from '@/components/ui/copy-button'
import type { Cloud } from '../cloud'
import { TILE_METRICS, TILE_SIZE_M, type PlotTile } from '../tileMetrics'
import { useScene } from '../useScene'
import { DatasetOverview } from './DatasetOverview'
import { surveyDetails } from './surveyDetails'

vi.mock('./location/LocationInset', () => ({ LocationInset: () => null }))
vi.mock('./fields/AttributeInventory', () => ({ AttributeInventory: () => null }))
vi.mock('@/components/ui/action-menu', () => ({ ActionMenu: () => null }))

const cloud: Cloud = {
  id: '3792',
  label: 'Survey',
  origin: [402049, 5693543],
  crs: 26911,
  size: 79,
  sourceCount: 24_348_492,
  source: 'Survey',
  ids: Uint32Array.of(0, 1),
  positions: Float32Array.of(0, 0, -0.1, 1, 1, 4),
  heightRange: [-0.1, 4],
  models: [{ id: 'source', label: 'Input', instance: Int32Array.of(-1, -1) }],
}

function tiles(side: number) {
  return Array.from({ length: side * side }, (_, i) => {
    const fm = {
      ...Object.fromEntries(TILE_METRICS.map(({ key }) => [key, 0])),
      tile_id: i + 1,
      tile_xmin: (i % side) * TILE_SIZE_M,
      tile_ymin: Math.floor(i / side) * TILE_SIZE_M,
      edge_tile: false,
    } as PlotTile
    return { fm, sat: { ...fm } }
  })
}

let view: ReactTestRenderer
function render(data = cloud) {
  const props = {
    select: vi.fn(),
    open: vi.fn(),
    onDownload: vi.fn(),
    plots: ['3792', '3793', '1-19'],
  }
  function Host() {
    const c = useScene(data, '#h=1,4')
    return <DatasetOverview c={c} {...props} />
  }
  act(() => {
    view = create(<Host />)
  })
  const button = (label: string) =>
    view.root
      .findAllByType('button')
      .find(
        (b) =>
          b.props['aria-label'] === label ||
          b.children.some((child) => typeof child === 'string' && child.trim() === label),
      )
  const press = (label: string) => {
    const item = button(label)
    if (!item) throw new Error('Missing button ' + label)
    act(() => item.props.onClick())
  }
  return { ...props, button, press }
}
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('reports source, loaded and filtered counts separately and wires the primary actions', () => {
  const { button, press, select, open, onDownload } = render()
  expect(view.root.findAllByType('dd').map((dd) => dd.children.join(''))).toEqual(
    expect.arrayContaining(['24,348,492', '2']),
  )
  expect(view.root.findAll((node) => node.children.includes('Matching filters'))[0].parent?.children[1]).toHaveProperty(
    'children',
    ['1'],
  )
  const more = button('Show more')!
  const description = () => view.root.findByProps({ id: more.props['aria-controls'] })
  expect(description().props.hidden).toBe(true)
  press('Show more')
  expect(description().props.hidden).toBe(false)
  press('Open Post-thinning · 10 May 2025')
  expect(select).toHaveBeenCalledWith('3793')
  press('Compare dates')
  expect(open).toHaveBeenCalledWith('dates')
  press('Data & export')
  expect(onDownload).toHaveBeenCalledOnce()
  press('Explore processing steps')
  expect(open).toHaveBeenCalledWith('methods')
  expect(view.root.findAllByProps({ title: 'Structural metrics' })).toHaveLength(0)
  expect(view.root.findByType(CopyButton).props.text).not.toContain('structural metrics')
})

it.each([
  { id: '3792', count: 24_348_492, doi: '16413783', side: 4 },
  { id: '3793', count: 36_579_544, doi: '16413783', side: 4 },
  { id: 'nazko', count: 20_327_256, doi: '16413742', side: 5 },
])(
  'opens the structural metrics and processing steps for $id with the correct survey credits',
  ({ id, count, doi, side }) => {
    const { open, press } = render({
      ...cloud,
      id,
      sourceCount: count,
      tiles: tiles(side),
      tileIds: Uint8Array.of(1, 1),
    })
    const action = view.root.findByProps({ title: 'Structural metrics' })
    expect(action.props.subtitle).toBe(`${side * side} tiles · 20 m · 27 metrics`)
    act(() => action.props.onClick())
    expect(open).toHaveBeenCalledWith('tiles')
    press('Explore processing steps')
    expect(open).toHaveBeenCalledWith('methods')
    const citation = view.root.findByType(CopyButton).props.text
    expect(citation).toContain('10.5281/zenodo.' + doi)
    expect(citation).toContain('3Dtrees supplied structural metrics for ' + side * side + ' tiles')
    if (id !== 'nazko') expect(citation).not.toContain('Nazko')
    expect(view.root.findAllByType('a').map((a) => a.props.href)).toContain('https://3dtrees.earth/legal/terms')
  },
)

it('provides a manual citation when the clipboard is unavailable and keeps UTC dates with source provenance', () => {
  render({ ...cloud, id: '3793', sourceCount: 36_579_544 })
  const { text, onResult } = view.root.findByType(CopyButton).props
  for (const reference of [
    'Irwin',
    '10 May 2025',
    'post_norm_1.laz',
    '10.5281/zenodo.16413783',
    'CC BY 4.0',
    'datasets/3793',
  ])
    expect(text).toContain(reference)
  expect(view.root.findAllByType('p').some((p) => p.children.join('').includes('8 May 2025'))).toBe(true)
  act(() => onResult({ copied: false, text }))
  expect(view.root.findByProps({ role: 'status' }).children).toEqual([text])
  act(() => onResult({ copied: true, text }))
  expect(view.root.findAllByProps({ role: 'status' })).toHaveLength(0)
})

it('saves only public IDs, discards unsafe values and removes the last bookmark', () => {
  const storage = { getItem: () => JSON.stringify(['local', 'private.laz', 22]), setItem: vi.fn(), removeItem: vi.fn() }
  vi.stubGlobal('localStorage', storage)
  const { button, press } = render()
  press('Save dataset on this device')
  expect(storage.setItem).toHaveBeenCalledWith(expect.any(String), '["3792"]')
  expect(button('Remove saved dataset')?.props['aria-pressed']).toBe(true)
  press('Remove saved dataset')
  expect(storage.removeItem).toHaveBeenCalledOnce()
})

it('reports denied storage without claiming a successful save', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {
      throw Error('blocked')
    },
  })
  const { press, button } = render()
  press('Save dataset on this device')
  expect(view.root.findByProps({ role: 'alert' }).children.join('')).toMatch(/storage is unavailable/)
  expect(button('Save dataset on this device')?.props['aria-pressed']).toBe(false)
})

it('does not attribute, link or save private files', () => {
  const getItem = vi.fn()
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem, setItem })
  const { button } = render({
    ...cloud,
    id: 'local',
    label: 'private.laz',
    sourceCount: 3,
    tiles: tiles(4),
    local: { normalized: false, originZ: 120, format: 6, segments: false, withheld: 1 },
  })
  expect(view.root.findAllByType('a')).toHaveLength(0)
  expect(view.root.findAllByType(CopyButton)).toHaveLength(0)
  expect(button('Save dataset on this device')).toBeUndefined()
  expect(button('Explore processing steps')).toBeUndefined()
  expect(view.root.findAllByProps({ title: 'Structural metrics' })).toHaveLength(0)
  // The name of the style picked last says nothing about a file.
  expect(getItem.mock.calls.flat().filter((key) => key !== 'pgmaps-lidar-explorer-look')).toEqual([])
  expect(setItem).not.toHaveBeenCalled()
  expect(view.root.findByType('h2').children).toEqual(['private.laz'])
  expect(view.root.findAllByType('p').some((p) => p.children.join('').includes('Withheld returns are excluded'))).toBe(
    true,
  )
})

it('labels Potree, the local metric frame and unscaled angles without inventing a LAS point format', () => {
  render({
    ...cloud,
    id: 'local',
    label: 'Private octree',
    crs: 0,
    sourceCount: 300,
    local: {
      normalized: false,
      originZ: 123.5,
      format: -1,
      potree: true,
      rawScanAngle: true,
      segments: false,
      withheld: 0,
    },
  })
  const text = JSON.stringify(view.toJSON())
  expect(text).toContain('Potree 2 octree')
  expect(text).toContain('Local frame (m)')
  expect(text).toContain('Raw values · units unknown')
  expect(text).toContain('lowest non-withheld elevation in the octree root is 123.5 m')
  expect(text).toContain('Withheld in root')
  expect(text).not.toMatch(/Point format|EPSG:0|LAS \/ LAZ/)
})

it('credits viewer predictions separately from the original survey', () => {
  const data = surveyDetails({
    ...cloud,
    models: [
      { ...cloud.models[0], id: 'fm', label: 'ForestMamba' },
      { ...cloud.models[0], id: 'sat', label: 'SegmentAnyTree' },
    ],
  })
  expect(data.processing).toContain('ForestMamba and SegmentAnyTree')
  expect(data.source?.citation).toContain('reduced sample with 3Dtrees predictions')
  expect(surveyDetails(cloud).processing).not.toContain('predictions')
})

it('keeps core counts distinct from the parent tile and credits the Nazko source separately', () => {
  const bc = surveyDetails({ ...cloud, id: '1-19', crs: 3157, sourceCount: 2 })
  expect(bc.sourceCount).toBe(2)
  expect(bc.sourceLabel).toBe('Source core')
  expect(bc.source?.citation).toContain('093G086')
  expect(bc.source?.licence).toBeUndefined()
  const nazko = surveyDetails({ ...cloud, id: 'nazko', crs: 3005, detailTile: 8, sourceCount: 20_327_256 })
  expect(nazko.sourceCount).toBe(20_327_256)
  expect(nazko.stage).toBe('Tile 8')
  expect(nazko.source?.citation).toContain('10.5281/zenodo.16413742')
})
