import { readFileSync } from 'node:fs'
import { act, create } from 'react-test-renderer'
import { expect, it, onTestFinished, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { optionsFromChildren } from '@/components/ui/styled-select'
import { ListState } from '@/components/ui/result-list'
import type { InventoryData } from '../../inventory/types'
import { toMetric } from '@/lib/lidar/sourceGrids'
import { NAZKO, type Cloud } from '../cloud'
import { Interval } from '../DisplayControls'
import { PlotCatalog } from './PlotCatalog'
import { SurveyMap } from './SurveyMap'

provideWindowTimers()

const inventory: InventoryData = JSON.parse(
  readFileSync(new URL('../../inventory/inventory.generated.json', import.meta.url), 'utf8'),
)
vi.mock('../../inventory/useInventoryData', () => ({ useInventoryData: () => ({ data: inventory, error: '' }) }))
const preview = vi.hoisted(() => vi.fn(() => null))
vi.mock('./PlotPreview3D', () => ({ PlotPreview3D: preview }))

async function render(withSurvey = true) {
  const ids = inventory.support.features.map((f) => String(f.properties!.id))
  const first = inventory.support.features[0]
  const [lon, lat] = first.geometry.coordinates[0][0]
  const cloud: Cloud = {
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
  const select = vi.fn()
  const get = vi.fn().mockRejectedValue(new Error('Offline'))
  vi.stubGlobal('fetch', get)
  let view!: ReturnType<typeof create>
  onTestFinished(() => {
    act(() => view?.unmount())
    vi.unstubAllGlobals()
  })
  await act(async () => {
    view = create(<PlotCatalog cloud={cloud} plots={withSurvey ? [...ids, NAZKO] : ids} select={select} />)
  })
  const rows = () => view.root.findAllByType('button').filter((b) => b.props['data-plot'])
  const row = (id: string) => rows().find((b) => b.props['data-plot'] === id)!
  const marker = (id: string) => view.root.findByProps({ 'data-map-plot': id })
  const control = (label: string) => view.root.findByProps({ 'aria-label': label })
  return { root: view.root, rows, row, marker, control, get, select }
}

it('links list and map without opening another point set until requested, even with the canopy layer offline', async () => {
  const { root, rows, row, marker, control, get, select } = await render()
  expect(rows()).toHaveLength(8)
  act(() => row('7-25').props.onClick())
  expect(marker('7-25').props['aria-pressed']).toBe(true)
  act(() => marker('4-12').props.onKeyDown({ key: 'Enter', preventDefault: vi.fn() }))
  expect(row('4-12').props['aria-pressed']).toBe(true)
  act(() => root.findByProps({ type: 'checkbox' }).props.onChange({ target: { checked: true } }))
  expect(rows()).toHaveLength(7)
  act(() => control('Search plots').props.onChange({ target: { value: 'RGB' } }))
  expect(rows()).toHaveLength(1)
  expect(marker(NAZKO).props['aria-pressed']).toBe(true)
  expect(select).not.toHaveBeenCalled()
  act(() => control('Open Nazko forest in Points').props.onClick())
  expect(select).toHaveBeenCalledExactlyOnceWith(NAZKO)
  expect(get).toHaveBeenCalledTimes(1)
  expect(get.mock.calls[0][0]).toContain('forestry.generated.json')
})

it('combines date and source point ranges with the map and restores all rows on reset', async () => {
  const { root, rows, marker, control, select, get } = await render()
  const points = () => root.findByType(Interval)
  expect(points().props.domain).toEqual([660, 20327256])
  act(() => control('Survey through').props.onChange({ target: { value: '2024-07-13' } }))
  expect(
    optionsFromChildren(control('Survey from').props.children).find((o) => o.value === '2024-10-05')?.disabled,
  ).toBe(true)
  act(() => points().props.onChange([135145, 135145]))
  expect(rows().map((r) => r.props['data-plot'])).toEqual(['4-12'])
  expect(marker('4-12').props['aria-pressed']).toBe(true)
  act(() => points().props.onChange([20000000, 20327256]))
  expect(rows()).toHaveLength(0)
  expect(root.findAllByProps({ 'data-map-plot': '4-12' })).toHaveLength(0)
  act(() => root.findByType(ListState).props.onReset())
  expect(rows()).toHaveLength(8)
  expect(points().props.value).toBeNull()
  expect(control('Survey through').props.value).toBe('')
  expect(select).not.toHaveBeenCalled()
  expect(get).toHaveBeenCalledTimes(1)
})

it('offers the visible row when the focused plot falls out of the current map view', async () => {
  const { root, rows, row, control, select } = await render()
  act(() => root.findByProps({ type: 'checkbox' }).props.onChange({ target: { checked: true } }))
  act(() => root.findByType(SurveyMap).props.setBounds([511665, 5971615, 511666, 5971616]))
  expect(rows()).toHaveLength(1)
  expect(row('4-12').props['aria-pressed']).toBe(true)
  act(() => control('Open BC core 4-12 in Points').props.onClick())
  expect(select).toHaveBeenCalledExactlyOnceWith('4-12')
  act(() => root.findByType(SurveyMap).props.setBounds([0, 0, 1, 1]))
  expect(rows()).toHaveLength(0)
  const clear = root.findAllByType('button').find((b) => b.children.includes('Clear map filter'))!
  act(() => clear.props.onClick())
  expect(rows()).toHaveLength(8)
  expect(root.findByProps({ type: 'checkbox' }).props.checked).toBe(false)
})

it('keeps a single-date inventory lightweight and previews only the chosen plot on request', async () => {
  const { root, row, control, select } = await render(false)
  expect(root.findAllByProps({ 'aria-label': 'Survey from' })).toHaveLength(0)
  expect(root.findByType(Interval).props.domain).toEqual([660, 157614])
  act(() => row('7-25').props.onClick())
  expect(preview).not.toHaveBeenCalled()
  const open = () => control('Preview 3D · BC core 7-25').props.onClick()
  await act(async () => {
    open()
    await vi.dynamicImportSettled()
  })
  const dialog = () => root.findByType(preview)
  expect(dialog().props.plot.id).toBe('7-25')
  expect(dialog().props.cloud.id).toBe('0-28')
  act(() => dialog().props.onClose())
  expect(root.findAllByType(preview)).toHaveLength(0)
  expect(select).not.toHaveBeenCalled()
  act(open)
  act(() => dialog().props.onOpen())
  expect(select).toHaveBeenCalledExactlyOnceWith('7-25')
  expect(root.findAllByType(preview)).toHaveLength(0)
})
