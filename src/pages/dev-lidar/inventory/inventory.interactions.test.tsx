import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { withStructure } from './structure'
import { createElement, type ReactNode } from 'react'
import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import { ResultRow } from '@/components/ui/result-list'
import { TabBar } from '@/components/ui/tab-bar'
import { NullableNumberField } from '@/components/ui/form-field'
import { ComparisonMap } from '../comparisons/ComparisonMap'
import { ComparisonProfile } from '../comparisons/ComparisonProfile'
import type { TreeCrop } from '../treeIsolation'
import { InventoryPoints } from './InventoryPoints'
import { InventoryViews } from './InventoryWorkspace'
import { downloadText } from '@/lib/download'
import type { InventoryData } from './types'
import { provideWindowTimers } from '@/lib/testing/windowTimers'

// Radix Select clears a timer through `window` when it unmounts (`src/lib/testing/windowTimers.ts`).
provideWindowTimers()
vi.mock('@/components/layout/MapSectionLayout', () => import('@/pages/dev-lidar/testing/mapSectionLayoutStub'))
vi.mock('@/components/interfaces/RibbonTaskPane', async (importOriginal) =>
  (await import('@/pages/dev-lidar/testing/ribbonPaneColumnsStub')).ribbonPaneColumnsStub(importOriginal),
)
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }))
// The InfoTip popover and the legend panel's media query need a browser window.
vi.mock('@/components/ui/info-tip', () => ({
  InfoTip: ({ children, label }: { children: ReactNode; label: string }) =>
    createElement('span', { 'aria-label': label }, children),
}))
// The Export menu opens in a portal; list its actions inline as buttons.
vi.mock('@/components/ui/action-menu', () => ({
  ActionMenu: ({ items }: { items: { id: string; type?: string; label?: string; onSelect?: () => void }[] }) =>
    createElement(
      'div',
      null,
      items
        .filter((item) => !item.type || item.type === 'action')
        .map((item) => createElement('button', { key: item.id, onClick: item.onSelect }, item.label)),
    ),
}))
vi.mock('./InventoryLegend', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./InventoryLegend')>()),
  InventoryLegend: () => null,
}))
vi.mock('@/components/ui/virtual-result-list', () => ({
  VirtualResultList: (p: { items: unknown[]; children: (i: unknown) => ReactNode }) => (
    <div>{p.items.slice(0, 3).map(p.children)}</div>
  ),
}))
vi.mock('../comparisons/ComparisonMap', () => ({
  ComparisonMap: (p: {
    label: string
    features?: { features: { properties: { id: string } }[] }
    onFeaturePick?: (id: string) => void
    onMapClick?: (p: number[]) => void
    drawing?: boolean
  }) => (
    <div
      data-map={p.label}
      data-features={p.features}
      data-pick={p.onFeaturePick}
      data-click={p.onMapClick}
      data-drawing={p.drawing}
    />
  ),
}))
vi.mock('../comparisons/ComparisonProfile', () => ({ ComparisonProfile: () => <div>Selected core profile</div> }))
vi.mock('./useInventoryPoints', () => ({
  useInventoryPoints: () => ({ core: null, crop: null, error: '', retry: vi.fn() }),
  returnMetrics: () => null,
}))
const data: InventoryData = withStructure(
  JSON.parse(readFileSync(new URL('./inventory.generated.json', import.meta.url), 'utf8')),
  JSON.parse(gunzipSync(readFileSync(new URL('../regional/data/structure.grid', import.meta.url))).toString()),
)
/** Text inside a node, through icons and nested components. */
const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('')
describe('inventory workflow interactions', () => {
  it('links original returns between 3D, the profile and keyboard controls, and resets for another candidate', () => {
    const crop: TreeCrop = {
      id: 'first',
      centre: [-123, 53],
      ground_m: 700,
      source_sha256: data.source_sha256,
      loaded_points: 2,
      available_nodes: 1,
      loaded_nodes: 1,
      budget_limited: false,
      withheld_filtered: false,
      points: [-0.1, 2].map((height, index) => ({
        lon: -123,
        lat: 53,
        z: 700 + height,
        height,
        index,
        node: 'original-laz-row',
        classification: -1,
      })),
    }
    const inspector = (id: string) => (
      <InventoryPoints crop={{ ...crop, id }} basemap="none" error="" neural retry={vi.fn()} />
    )
    let view: ReturnType<typeof create>
    act(() => {
      view = create(inspector('first'))
    })
    const map = () => view.root.findByType(ComparisonMap).props
    const profile = () => view.root.findByType(ComparisonProfile).props
    const click = (label: string) => act(() => view.root.findByProps({ 'aria-label': label }).props.onClick())
    try {
      expect(profile().minHeight).toBe(-1)
      act(() => map().onPointPick(crop.points[1]))
      expect(profile().picked).toBe(crop.points[1])
      act(() => profile().onPick(crop.points[0]))
      expect(map().picked).toBe(crop.points[0])
      expect(view!.root.findByProps({ role: 'status' }).children.join('')).toContain('Row 0 · -0.10 m')
      click('Next inventory return')
      expect(map().picked).toBe(crop.points[1])
      click('Previous inventory return')
      expect(profile().picked).toBe(crop.points[0])
      click('Clear picked inventory return')
      expect(profile().picked).toBeNull()
      click('Inspect first inventory return')
      expect(map().picked).toBe(crop.points[0])
      const section = () =>
        act(() =>
          view.root
            .findAllByType('button')
            .find((b) => textOf(b) === 'Cross-section')!
            .props.onClick(),
        )
      section()
      expect(profile().crop.points).toEqual([crop.points[1]])
      expect(profile().picked).toBeNull()
      click('Inspect first inventory return')
      expect(map().picked).toBe(crop.points[1])
      expect(view!.root.findByProps({ 'aria-label': 'Next inventory return' }).props.disabled).toBe(true)
      section()
      expect(profile().picked).toBe(crop.points[1])
      act(() => view.update(inspector('second')))
      expect(map().picked).toBeNull()
      expect(profile().picked).toBeNull()
    } finally {
      act(() => view.unmount())
    }
  })
  it('links the candidate table to map selection and keeps display ranges separate from analysis and exports', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
    let view: ReturnType<typeof create>
    try {
      act(() => {
        view = create(
          <MemoryRouter>
            <InventoryViews data={data} basemap="none" />
          </MemoryRouter>,
        )
      })
      const root = () => view!.root
      const map = () => root().findByProps({ 'data-map': 'Tree inventory crown map' })
      const features = () =>
        map().props['data-features'].features as { properties: { id: string; label: number; selected: boolean } }[]
      const button = (label: string) =>
        root()
          .findAllByType('button')
          .find((b) => b.props['aria-label'] === label || textOf(b) === label)!
      const click = (label: string) => act(() => button(label).props.onClick())
      const minimum = () => root().findByProps({ label: 'Minimum Height (m)' }).findByType('input')
      act(() =>
        root()
          .findByProps({ 'aria-label': 'Inventory method' })
          .props.onChange({ target: { value: 'sat' } }),
      )
      click('Candidates')
      const summary = () => textOf(root().findByProps({ 'aria-label': 'Inventory summary' }))
      const baseline = summary()
      const rows = () =>
        root().findByProps({ 'aria-label': 'Inventory candidates' }).findByType('tbody').findAllByType('tr')
      const selected = () =>
        features()
          .filter((f) => f.properties.selected)
          .map((f) => f.properties.label)
      const id66 = features().find((f) => f.properties.label === 66)!.properties.id
      expect(rows()).toHaveLength(162)
      click('Sort by Height (m)')
      click('Sort by Height (m)')
      expect(root().findByProps({ 'aria-sort': 'descending' }).findByType('button').props['aria-label']).toBe(
        'Sort by Height (m)',
      )
      expect(rows()[0].findByType('button').props['aria-label']).toBe('Inspect candidate 174 in core 1-19')
      act(() => minimum().props.onChange({ target: { value: '20' } }))
      expect(rows()).toHaveLength(124)
      expect(features()).toHaveLength(162)
      act(() =>
        root()
          .findByProps({ 'aria-label': 'Filter map by candidate range' })
          .props.onChange({ target: { checked: true } }),
      )
      expect(features()).toHaveLength(124)
      expect(summary()).toBe(baseline)
      click('GeoJSON')
      expect(JSON.parse(vi.mocked(downloadText).mock.calls.at(-1)![0]).features).toHaveLength(162)
      click('Inspect candidate 0 in core 1-19')
      expect(selected()).toEqual([0])
      act(() => map().props['data-pick'](id66))
      expect(button('Inspect candidate 66 in core 1-19').props['aria-pressed']).toBe(true)
      click('Clear selection')
      expect(selected()).toEqual([])
      click('Select first')
      expect(selected()).toHaveLength(1)
      act(() => minimum().props.onChange({ target: { value: '99' } }))
      expect(features()).toHaveLength(0)
      expect(selected()).toEqual([])
      click('Stand & size classes')
      expect(features()).toHaveLength(162)
      click('Candidates')
      expect(features()).toHaveLength(0)
      act(() =>
        root()
          .findAllByType(NullableNumberField)
          .find((n) => n.props.label === 'Maximum Height (m)')!
          .props.onValueChange(90),
      )
      expect(textOf(root())).toContain('Range paused')
      expect(features()).toHaveLength(162)
      click('Clear range')
      expect(rows()).toHaveLength(162)
      expect(minimum().props.value).toBe('')
    } finally {
      act(() => view!.unmount())
      vi.unstubAllGlobals()
    }
  })
  it('switches executed methods, reviews candidates, imports a boundary and exports scoped stand/tree tables', async () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    })
    let renderer: ReturnType<typeof create>
    try {
      await act(async () => {
        renderer = create(
          <MemoryRouter>
            <InventoryViews data={data} basemap="none" />
          </MemoryRouter>,
        )
      })
      const root = () => renderer!.root
      const map = () => root().findByProps({ 'data-map': 'Tree inventory crown map' })
      const button = (text: string) =>
        root()
          .findAllByType('button')
          .find((b) => textOf(b) === text)!
      expect(map().props['data-features'].features.length).toBeGreaterThan(50)
      await act(async () =>
        root()
          .findByProps({ 'aria-label': 'Inventory method' })
          .props.onChange({ target: { value: 'sat' } }),
      )
      const browse = async (id: string) => {
        await act(async () =>
          root()
            .findAllByType(TabBar)
            .find((n) => n.props.label === 'Inventory panel tab')!
            .props.onChange('list'),
        )
        await act(async () =>
          root()
            .findByProps({ 'aria-label': 'Inventory tree search' })
            .props.onChange({ target: { value: id } }),
        )
      }
      const jump = data.crowns.features.find((t) => t.properties.local_id === 'foresttools-base:7-25:82')!.properties
      await browse(jump.id)
      await act(async () => button('Open foresttools-base · 7-25 · #82').props.onClick())
      expect(root().findByProps({ 'aria-label': 'Inventory area preset' }).props.value).toBe('7-25')
      expect(root().findByProps({ 'aria-label': 'Inventory method' }).props.value).toBe('foresttools-base')
      expect(textOf(root())).toContain(jump.id)
      await browse('sat:1-19:6')
      await act(async () => button('Open sat · 1-19 · #6').props.onClick())
      expect(textOf(root())).toContain('Of 412 upper returns around one peak, #6 has 263 and #11 has 93.')
      await act(async () => button('Inspect partner #11').props.onClick())
      expect(textOf(root())).toContain('Inspect partner #6')
      await browse('')
      const splits = root()
        .findAllByType('button')
        .find((b) => textOf(b).startsWith('Possible splits ('))!
      await act(async () => splits.props.onClick())
      expect(root().findByProps({ 'aria-label': 'Inventory tree search' }).props.value).toBe('possible split')
      await act(async () =>
        root()
          .findAllByType(TabBar)
          .find((n) => n.props.label === 'Inventory panel tab')!
          .props.onChange('tree'),
      )
      expect(textOf(root())).toContain('Reviewing possible splits')
      await act(async () => button('Exit queue').props.onClick())
      expect(textOf(root())).not.toContain('Reviewing possible splits')
      await browse('sat:1-19:0')
      await act(async () =>
        root()
          .findAllByType(ResultRow)
          .find((r) => r.props.title.startsWith('#0 · 1-19'))!
          .props.onClick(),
      )
      const before = map().props['data-features'].features.length
      const first = map().props['data-features'].features[0].properties.id
      await act(async () => map().props['data-pick'](first))
      await act(async () =>
        root()
          .findByProps({ 'aria-label': 'Inventory review status' })
          .props.onChange({ target: { value: 'excluded' } }),
      )
      const saved = JSON.parse(storage.get(`pgmaps-inventory-review-${data.run_id}`)!)
      expect(saved.reviews[first].status).toBe('excluded')
      await act(async () => button('Tree CSV').props.onClick())
      expect(vi.mocked(downloadText).mock.calls.at(-1)![0]).toContain('excluded')
      await act(async () => button('Stand CSV').props.onClick())
      expect(vi.mocked(downloadText).mock.calls.at(-1)![0]).toContain('supported_hectares')
      await act(async () =>
        root()
          .findAllByType(TabBar)
          .find((n) => n.props.label === 'Inventory panel tab')!
          .props.onChange('models'),
      )
      await act(async () =>
        root()
          .findByProps({ 'aria-label': 'Inventory species scenario' })
          .props.onChange({ target: { value: 'reviewed' } }),
      )
      await act(async () => button('GeoJSON').props.onClick())
      const exported = JSON.parse(vi.mocked(downloadText).mock.calls.at(-1)![0])
      expect(exported.metadata.rules.speciesMode).toBe('reviewed')
      expect(exported.metadata.processing.foresttools_version).toBe('1.0.4')
      expect(
        exported.features.every((f: { properties: { total_stem_m3: null } }) => f.properties.total_stem_m3 === null),
      ).toBe(true)
      await act(async () => button('Draw polygon').props.onClick())
      expect(map().props['data-drawing']).toBe(true)
      const ring = data.support.features.find((f) => f.properties?.id === '1-19')!.geometry.coordinates[0]
      for (const p of ring.slice(0, -1)) await act(async () => map().props['data-click'](p))
      await act(async () => button('Finish polygon').props.onClick())
      expect(map().props['data-drawing']).toBe(false)
      expect(root().findByProps({ 'aria-label': 'Inventory area preset' }).props.value).toBe('custom')
      expect(map().props['data-features'].features.length).toBe(before)
      await act(async () =>
        root()
          .findByProps({ 'aria-label': 'Import inventory polygon' })
          .props.onChange({ target: { files: [{ size: 20, text: async () => '{}' }], value: 'fake' } }),
      )
      expect(
        root()
          .findAllByProps({ role: 'status' })
          .some((n) => textOf(n).includes('Polygon')),
      ).toBe(true)
      await browse(jump.id)
      expect(
        root()
          .findAllByProps({ role: 'status' })
          .some((n) => n.children.join('').includes('Outside the drawn boundary')),
      ).toBe(true)
      expect(root().findByProps({ 'aria-label': 'Inventory area preset' }).props.value).toBe('custom')
      await act(async () => button('Save reviews').props.onClick())
      expect(JSON.parse(vi.mocked(downloadText).mock.calls.at(-1)![0]).reviews[first].status).toBe('excluded')
      await act(async () => renderer!.unmount())
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
