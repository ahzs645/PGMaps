import type { ReactNode } from 'react'
import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { StyledSelect } from '@/components/ui/form-field'
import { PointScene, type PointSceneProps } from '@pgmaps/geo-toolkit/visualizations/react'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { NAZKO, type Cloud } from '../cloud'
import { usePlot } from '../usePlot'
import type { CatalogPlot } from './catalogData'
import { PlotPreview3D } from './PlotPreview3D'

provideWindowTimers()

vi.mock('@/components/ui/dialog-shell', () => ({
  PanelDialog: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
    <>
      {children}
      {footer}
    </>
  ),
}))
vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null }))
vi.mock('../usePlot', () => ({ PLOTS: ['1-19'], usePlot: vi.fn() }))

function plot(id = '3792'): CatalogPlot {
  return {
    id,
    label: 'Plot ' + id,
    survey: '3792',
    centre: null,
    origin: null,
    count: null,
    sourceCount: null,
    models: [],
    apices: [],
    distance: null,
  }
}

function fixture(): Cloud {
  return {
    id: '3792',
    label: 'Survey preview',
    crs: 26911,
    source: 'fixture',
    size: 80,
    origin: [402050, 5693542],
    ids: Uint32Array.of(70, 88, 32, 16),
    positions: Float32Array.of(3, 6, -0.1, 8, 19, 1, 34, 44, 10.25, 27, 52, 18),
    heightRange: [-0.1, 18],
    sourceCount: 3000,
    models: [
      {
        id: 'fm',
        label: 'ForestMamba',
        instance: Int32Array.of(1, -1, 9, 9),
        score: Float32Array.of(0.8, NaN, 0.6, 0.9),
      },
      { id: 'sat', label: 'SegmentAnyTree', instance: Int32Array.of(8, 9, 0, 10) },
    ],
  }
}

let view: ReturnType<typeof create>
const scene = () => view.root.findByType(PointScene).props as PointSceneProps
const button = (name: string) =>
  view.root.findAllByType('button').find((b) => b.props['aria-label'] === name || read(b).trim() === name)!
const status = () => view.root.findByProps({ role: 'status' }).children.join('')
const read = (node: ReactTestInstance): string =>
  node.children.map((child) => (typeof child === 'string' ? child : read(child))).join('')
const props = () => ({ plot: plot(), cloud: fixture(), onClose: vi.fn(), onOpen: vi.fn() })
afterEach(() => {
  act(() => view?.unmount())
  vi.resetAllMocks()
})

it('reuses the loaded plot, keeps the camera and pick across tree models, and guards the scroll wheel', () => {
  const handlers = props()
  act(() => {
    view = create(<PlotPreview3D {...handlers} />)
  })
  const first = scene()
  expect(first.fieldOfView).toBe(60)
  expect(first.requireZoomModifier).toBe(true)
  expect(first.positions).toEqual(handlers.cloud.positions)
  expect(first.bounds).toEqual([3, 6, Math.fround(-0.1), 34, 52, 18])
  const moved = { ...first.camera, azimuth: 144, zoom: 3 }
  act(() => first.onCameraChange(moved))
  act(() => scene().onPick!(2))
  expect(status()).toContain('Return 32')
  act(() => button('Trees').props.onClick())
  expect(scene().camera).toEqual(moved)
  expect(scene().positions).toBe(first.positions)
  expect(scene().selected).toBe(2)
  expect(status()).toContain('Tree ID 9')
  expect([...scene().colors.slice(6, 9)]).toEqual([41, 41, 41])
  expect(read(view.root)).toContain('scores ≤ 0.6')
  act(() => view.root.findByType(StyledSelect).props.onChange({ target: { value: 'sat' } }))
  expect(status()).toContain('Tree ID 0')
  expect(read(view.root)).not.toContain('scores ≤ 0.6')
  act(() => button('Eye-dome lighting').props.onClick())
  expect(scene().eyeDomeLighting).toBe(true)
  act(() => button('Reset preview camera').props.onClick())
  expect(scene().camera).toEqual(first.camera)
  act(() => button('Height').props.onClick())
  expect(scene().colors).toBe(first.colors)
  expect(usePlot).not.toHaveBeenCalled()
  expect(handlers.onOpen).not.toHaveBeenCalled()
  act(() => button('Open Points').props.onClick())
  expect(handlers.onOpen).toHaveBeenCalledOnce()
  act(() => view.root.findByType(PanelDialog).props.onClose())
  expect(handlers.onClose).toHaveBeenCalledOnce()
})

it('bounds GPU rows, picks the original return and disables Trees with no assigned samples', () => {
  const data = props()
  const n = 80000
  data.cloud.ids = Uint32Array.from({ length: n }, (_, i) => 400 + i)
  data.cloud.positions = Float32Array.from({ length: 3 * n }, (_, i) => i % 16)
  data.cloud.sourceCount = 2 * n
  data.cloud.models = [{ id: 'fm', label: 'ForestMamba', instance: new Int32Array(n).fill(-1) }]
  act(() => {
    view = create(<PlotPreview3D {...data} />)
  })
  expect(scene().positions).toHaveLength(3 * 40000)
  expect(scene().colors).toHaveLength(3 * 40000)
  expect(scene().positions.slice(0, 3)).toEqual(data.cloud.positions.slice(3, 6))
  act(() => scene().onPick!(0))
  expect(status()).toContain('Return 401')
  expect(button('Trees').props.disabled).toBe(true)
  expect(read(view.root)).toContain('40,000 of 80,000 loaded returns')
  expect(usePlot).not.toHaveBeenCalled()
})

it('requests only the selected bundled plot, reports failures and can retry without opening Points', () => {
  const data = props()
  const retry = vi.fn()
  const result = { cloud: null, error: null, retry }
  const loader = vi.mocked(usePlot).mockReturnValue(result)
  const render = () => <PlotPreview3D {...data} plot={plot('1-19')} />
  act(() => {
    view = create(render())
  })
  expect(status()).toContain('Loading plot preview')
  expect(loader).toHaveBeenCalledExactlyOnceWith('1-19', undefined)
  loader.mockReturnValue({ ...result, error: 'Worker unavailable' })
  act(() => view.update(render()))
  expect(read(view.root.findByProps({ role: 'alert' }))).toContain('Plot 1-19')
  act(() => button('Retry preview').props.onClick())
  expect(retry).toHaveBeenCalledOnce()
  loader.mockReturnValue({ ...result, cloud: { ...fixture(), id: '1-19' } })
  act(() => view.update(render()))
  expect(scene().positions).toHaveLength(12)
  expect(data.onOpen).not.toHaveBeenCalled()
})

it('rejects unavailable and unknown plots, then loads the attached companion by its registered ID', () => {
  const data = props()
  const render = (id: string) => <PlotPreview3D {...data} plot={plot(id)} />
  act(() => {
    view = create(render('3793'))
  })
  for (const id of ['3793', NAZKO, 'unknown']) {
    act(() => view.update(render(id)))
    expect(view.root.findAllByType(PointScene)).toHaveLength(0)
    expect(read(view.root.findByProps({ role: 'alert' }))).toContain('no point preview')
  }
  expect(usePlot).not.toHaveBeenCalled()
  const survey = { overview: 'blob:overview', pair: { '3792': 'blob:pre', '3793': 'blob:post' } }
  vi.mocked(usePlot).mockReturnValue({ cloud: { ...fixture(), id: '3793' }, error: null, retry: vi.fn() })
  act(() => view.update(<PlotPreview3D {...data} plot={plot('3793')} survey={survey} />))
  expect(usePlot).toHaveBeenCalledExactlyOnceWith('3793', survey)
  expect(scene().positions).toHaveLength(12)
})
