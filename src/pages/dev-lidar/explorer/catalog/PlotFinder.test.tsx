import { readFileSync } from 'node:fs'
import type { ReactNode } from 'react'
import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { expect, it, onTestFinished, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { optionsFromChildren } from '@/components/ui/styled-select'
import { ListState } from '@/components/ui/result-list'
import type { InventoryData } from '../../inventory/types'
import { toMetric } from '@/lib/lidar/sourceGrids'
import { NAZKO, type Cloud } from '../cloud'
import { Interval } from '../DisplayControls'
import { PlotFinder, type PlotFinderProps } from './PlotFinder'
import { PlotMap } from './PlotMap'

provideWindowTimers()

const inventory: InventoryData = JSON.parse(
  readFileSync(new URL('../../inventory/inventory.generated.json', import.meta.url), 'utf8'),
)
vi.mock('../../inventory/useInventoryData', () => ({ useInventoryData: () => ({ data: inventory, error: '' }) }))
const preview = vi.hoisted(() => vi.fn(() => null))
vi.mock('./PlotPreview3D', () => ({ PlotPreview3D: preview }))
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }))
// The browser test covers the real map.
vi.mock('./PlotMap', () => ({ PlotMap: () => null }))
vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: { children?: ReactNode }) => children
  return { Dialog: Pass, DialogContent: Pass, DialogTitle: Pass, DialogDescription: Pass }
})

const ids = inventory.support.features.map((f) => String(f.properties!.id))
const [lon, lat] = inventory.support.features[0].geometry.coordinates[0][0]
const core: Cloud = {
  id: ids[0],
  label: 'BC core ' + ids[0],
  origin: toMetric(lon, lat).map(Math.round) as [number, number],
  crs: 3157,
  size: 50,
  sourceCount: 660,
  source: inventory.source_sha256,
  ids: new Uint32Array(660),
  positions: new Float32Array(),
  heightRange: [0, 40],
  models: [{ id: 'sat', label: 'SegmentAnyTree', instance: new Int32Array() }],
}
const text = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(text).join('')

async function render(props: Partial<PlotFinderProps> = {}) {
  const select = vi.fn()
  const onClose = vi.fn()
  const get = vi.fn().mockRejectedValue(new Error('Offline'))
  vi.stubGlobal('fetch', get)
  let view!: ReturnType<typeof create>
  onTestFinished(() => {
    act(() => view?.unmount())
    vi.unstubAllGlobals()
    preview.mockClear()
  })
  await act(async () => {
    view = create(<PlotFinder cloud={core} plots={ids} select={select} onClose={onClose} {...props} />)
  })
  const { root } = view
  const rows = () => root.findAllByType('button').filter((b) => b.props['data-plot'])
  const row = (id: string) => rows().find((b) => b.props['data-plot'] === id)!
  const control = (label: string) => root.findByProps({ 'aria-label': label })
  const button = (label: string) => root.findAllByType('button').find((b) => text(b).trim() === label)
  const map = () => root.findByType(PlotMap).props as Parameters<typeof PlotMap>[0]
  const card = () => root.findAllByProps({ 'aria-label': 'Selected plot' })[0]
  const settle = (run: () => void) =>
    act(async () => {
      run()
      await vi.dynamicImportSettled()
    })
  return { root, rows, row, control, button, map, card, get, select, onClose, settle }
}

it('links the rows and the map, and reads a preview only for the selected plot', async () => {
  const { rows, row, map, card, button, get, select, settle } = await render()
  expect(rows()).toHaveLength(10)
  expect(map().places).toHaveLength(10)
  expect(card()).toBeUndefined()
  act(() => row('7-25').props.onMouseEnter())
  expect(map().hover).toBe('7-25')
  act(() => map().onHover('4-12'))
  expect(row('4-12').props.className).toContain('bg-teal-50')
  expect(preview).not.toHaveBeenCalled()

  await settle(() => row('7-25').props.onClick())
  expect(map().selection).toEqual({ id: '7-25' })
  await settle(() => map().onSelect('4-12'))
  expect(row('4-12').props['aria-pressed']).toBe(true)
  expect(text(card())).toContain('BC core 4-12')
  expect(text(card())).toContain('135,145')
  expect(text(card())).toContain('EPSG:3157')
  expect(preview.mock.lastCall).toMatchObject([{ plot: { id: '4-12' }, cloud: { id: ids[0] } }, undefined])
  expect(select).not.toHaveBeenCalled()
  act(() => button('Open plot')!.props.onClick())
  expect(select).toHaveBeenCalledExactlyOnceWith('4-12')
  expect(get).toHaveBeenCalledTimes(1)
  expect(get.mock.calls[0][0]).toContain('forestry.generated.json')
})

it('marks the current plot, and the plots that need a local file', async () => {
  const attach = vi.fn()
  const { row, map, card, button, onClose, settle } = await render({ attach })
  await settle(() => row(ids[0]).props.onClick())
  expect(text(card())).toContain('Current plot')
  expect(button('Open plot')).toBeUndefined()
  preview.mockClear()
  expect(text(row(NAZKO))).toContain('Needs a local file to open')
  expect(map().needsFile('3792')).toBe(true)
  await settle(() => row(NAZKO).props.onClick())
  expect(text(card())).toContain('Needs a local file')
  expect(button('Open plot')).toBeUndefined()
  expect(preview).not.toHaveBeenCalled()
  act(() => button('Open survey file…')!.props.onClick())
  expect(onClose).toHaveBeenCalledOnce()
  expect(attach).toHaveBeenCalledOnce()
})

it('combines the filters with the map and restores every row on reset', async () => {
  const { root, rows, map, control } = await render()
  const points = () => root.findByType(Interval)
  const change = (label: string, value: string) => act(() => control(label).props.onChange({ target: { value } }))
  expect(points().props.domain).toEqual([660, 36579544])
  change('Survey through', '2024-07-13')
  expect(
    optionsFromChildren(control('Survey from').props.children).find((o) => o.value === '2024-10-05')?.disabled,
  ).toBe(true)
  act(() => points().props.onChange([135145, 135145]))
  expect(rows().map((r) => r.props['data-plot'])).toEqual(['4-12'])
  expect(map().shown.map((p) => p.id)).toEqual(['4-12'])
  change('Survey', 'nazko')
  expect(rows()).toHaveLength(0)
  act(() => root.findByType(ListState).props.onReset())
  expect(rows()).toHaveLength(10)
  expect(points().props.value).toBeNull()
  change('Survey', 'nazko')
  expect(rows().map((r) => r.props['data-plot'])).toEqual([NAZKO])
})

it('limits the list to the map view', async () => {
  const { root, rows, map } = await render()
  act(() => root.findByProps({ type: 'checkbox' }).props.onChange({ target: { checked: true } }))
  const [w, s, e, n] = map().places.find((p) => p.id === '4-12')!.bounds
  act(() => map().onBounds([(w + e) / 2, (s + n) / 2, e, n]))
  expect(rows().map((r) => r.props['data-plot'])).toEqual(['4-12'])
  act(() => map().onBounds([0, 0, 1, 1]))
  expect(rows()).toHaveLength(0)
  act(() => root.findByType(ListState).props.onReset())
  expect(rows()).toHaveLength(10)
})

it('keeps an opened file off the map, even one that reuses a published ID and grid', async () => {
  const local: Cloud = {
    ...core,
    id: 'local',
    label: 'Private stand.laz',
    origin: [600123, 6100456],
    local: { normalized: true, originZ: 0, segments: false, withheld: 0, format: 6 },
  }
  const published = JSON.stringify((await render()).map().places)
  const first = await render({ cloud: local })
  expect(text(first.row('local'))).toContain('Local file · not on the map')
  await first.settle(() => first.row('local').props.onClick())
  expect(text(first.card())).toContain('not on the map')
  const { selection, ...sent } = first.map()
  expect(selection).toBeNull()
  expect(JSON.stringify(sent.places)).toBe(published)
  expect(JSON.stringify(sent)).not.toContain('Private')
  const second = await render({ cloud: { ...local, id: ids[1] } })
  expect(JSON.stringify(second.map().places)).toBe(published)
  expect(second.map().currentId).toBe('')
})

it('opens any other square of the survey from the map, without listing it or reading it first', async () => {
  const { map, card, rows, button, select, settle } = await render()
  await settle(() => map().onSelect('20-10'))
  expect(text(card())).toContain('BC square 20-10')
  expect(text(card())).toContain('No tree model here')
  expect(text(card())).not.toContain('Not available')
  expect(rows()).toHaveLength(10)
  expect(map().shown.find(({ id }) => id === '20-10')).toMatchObject({ short: '20-10' })
  expect(map().selection).toEqual({ id: '20-10' })
  expect(preview).not.toHaveBeenCalled()
  act(() => button('Open square')!.props.onClick())
  expect(select).toHaveBeenCalledExactlyOnceWith('20-10')
})
