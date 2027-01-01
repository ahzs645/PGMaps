import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import { sceneCsv } from '../sceneExport'
import { useScene, type SceneController } from '../useScene'
import { SectionView } from './SectionView'

// Supply layout dimensions in Node. Projection, hit indexing, scene selection and CSV are real.
vi.mock('@pgmaps/geo-toolkit/visualizations/react', async (original) => ({
  ...(await original<typeof import('@pgmaps/geo-toolkit/visualizations/react')>()),
  ChartViewport: ({ children }: { children: (height: number) => unknown }) => children(200),
  SizedChart: ({ children }: { children: (width: number) => unknown }) => children(240),
}))

const cloud: Cloud = {
  id: 'local',
  source: 'local',
  label: 'Local plot',
  size: 20,
  crs: 0,
  origin: [100, 200],
  sourceCount: 10,
  ids: new Uint32Array([501, 82, 9, 904, 308, 75]),
  positions: new Float32Array([1, 9, -0.25, 2, 10.5, 4, 3, 11, 9, 4, 11.125, 24, 5, 10, 17, 6, 9.75, 21]),
  xy: new Float64Array([1.00000001, 9, 2, 10.5, 3, 11, 4, 11.125, 5, 10, 6, 9.75]),
  heightRange: [-0.25, 24],
  classification: new Uint8Array([1, 1, 1, 1, 2, 1]),
  models: [{ id: 'source', label: 'Source', instance: new Int32Array(6).fill(-1) }],
  local: { normalized: true, originZ: 0, withheld: 0, format: 3, segments: false },
}

let view: ReactTestRenderer
const scene = () => view.root.findByType(SectionView).props.c as SceneController
function mount(data: Cloud, hash: string) {
  vi.stubGlobal('window', withWindowTimers({ devicePixelRatio: 1 }))
  function TestSection() {
    const c = useScene(data, hash)
    return <SectionView c={c} />
  }
  act(() => {
    view = create(<TestSection />)
  })
}
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('links keyboard picks and exports to the complete filtered section despite dim context and a one-point budget', async () => {
  mount(cloud, '#axis=y&center=10&width=2&color=class&hidden=2&ghost=1')
  act(() => {
    scene().setBoundary(new Uint8Array([1, 1, 1, 1, 1, 0]))
    scene().patch({ budget: 1 })
  })
  const plot = (plan = false) => view.root.findByProps({ 'aria-label': plan ? 'Section plan' : 'Height profile' }).props
  const key = (key: string, plan = false, shiftKey = false) => {
    const e = { key, shiftKey, preventDefault: vi.fn(), stopPropagation: vi.fn() }
    act(() => plot(plan).onKeyDown(e))
    expect(e.preventDefault).toHaveBeenCalledOnce()
    if (key === 'Escape') expect(e.stopPropagation).toHaveBeenCalledOnce()
  }
  expect(plot()['aria-description']).toContain('Local X')
  expect(plot()['aria-description']).toContain('Home and End')
  expect(plot().tabIndex).toBe(0)
  expect(JSON.stringify(view.toJSON())).not.toMatch(/Easting|Northing|E–W|N–S/)
  expect([...scene().selection.rows]).toEqual([0, 1, 2])
  key('ArrowLeft')
  expect(scene().picked).toBe(2)
  key('ArrowRight')
  expect(scene().picked).toBe(0)
  key('End')
  expect(scene().picked).toBe(2)
  key('Home')
  key('ArrowRight')
  expect(scene().picked).toBe(1)
  expect([...scene().geometry!.indices]).toEqual([1])
  const [header, ...rows] = (await sceneCsv(scene()).text())
    .trim()
    .split('\r\n')
    .map((row) => row.split(','))
  const column = (name: string) => rows.map((row) => row[header.indexOf(name)])
  expect(column('source_index')).toEqual(['501', '82', '9'])
  expect(column('height_m')).toEqual(['-0.25', '4', '9'])
  expect(column('east_m')).toEqual(['101.00000001', '102', '103'])
  expect(column('epsg')).toEqual(['', '', ''])
  key('ArrowUp', true)
  expect(scene().s.filters.section?.center).toBe(10.5)
  expect([...scene().selection.rows]).toEqual([1, 2, 3])
  key('ArrowUp', true, true)
  expect(scene().s.filters.section?.width).toBe(2.5)
  key('Escape')
  expect(scene().picked).toBeNull()
  act(() => scene().setBoundary(new Uint8Array(6)))
  key('End')
  key('ArrowLeft')
  expect(scene().picked).toBeNull()
})

it('labels repeated display groups and dimmed model scores even when there is no short category legend', () => {
  const n = 65
  const groups = Uint16Array.from({ length: n }, (_, i) => i)
  mount(
    {
      ...cloud,
      sourceCount: n,
      ids: Uint32Array.from(groups),
      positions: new Float32Array(3 * n),
      xy: undefined,
      classification: undefined,
      local: { ...cloud.local!, segments: true, potree: true },
      models: [
        {
          id: 'fm',
          label: 'ForestMamba',
          instance: Int32Array.from(groups),
          colorId: groups,
          score: new Float32Array(n).fill(0.5),
        },
      ],
    },
    '#axis=y&center=0&width=1&color=colorId',
  )
  expect(JSON.stringify(view.toJSON())).toContain('Display colour groups')
  expect(JSON.stringify(view.toJSON())).not.toContain('Recorded RGB')
  act(() => {
    scene().attribute('instance')
    scene().patch({ dimLowScores: true })
  })
  expect(JSON.stringify(view.toJSON())).toContain('Dark grey marks scores ≤ 0.6')
})
