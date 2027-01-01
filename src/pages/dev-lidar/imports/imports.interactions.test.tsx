import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ImportWorkspace } from './ImportWorkspace'
import { RegistryContext } from '@effect/atom-react'
import { testRegistry } from '@/lib/state/testing'
import { importSessionAtom } from './session'
import { downloadText } from '@/lib/download'
// Radix's menu needs a DOM; the double is a plain <select> with the same props.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))
vi.mock('@/components/layout/MapSectionLayout', () => import('@/pages/dev-lidar/testing/mapSectionLayoutStub'))
vi.mock('@/components/interfaces/RibbonTaskPane', async (importOriginal) =>
  (await import('@/pages/dev-lidar/testing/ribbonPaneColumnsStub')).ribbonPaneColumnsStub(importOriginal),
)
// The InfoTip popover needs a browser window.
vi.mock('@/components/ui/info-tip', () => ({
  InfoTip: ({ children, label }: { children: ReactNode; label: string }) => <span aria-label={label}>{children}</span>,
}))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))
vi.mock('./ImportMap', () => ({ ImportMap: (p: unknown) => <div data-import-map={p} /> }))
vi.mock('@/components/ui/virtual-result-list', () => ({
  VirtualResultList: (p: { items: unknown[]; children: (i: unknown) => ReactNode }) => (
    <div>
      {p.items.map((item, i) => (
        <div key={i}>{p.children(item)}</div>
      ))}
    </div>
  ),
}))
let renderer: ReactTestRenderer
// The workspace's registry: the session lasts while it does, as the module-level store did within a test.
let registry = testRegistry()
const getImportSession = () => registry.get(importSessionAtom)
const features = {
  type: 'FeatureCollection',
  features: [0, 1].map((candidate_id) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122.8 + candidate_id * 0.001, 53.9] },
    properties: { candidate_id, model: 'sat', assigned_returns: 2088 },
  })),
}
const file = (name: string, value: unknown) => new File([JSON.stringify(value)], name)
const root = () => renderer.root
const mapProps = () =>
  root()
    .findAllByType('div')
    .find((n) => n.props['data-import-map'])!.props['data-import-map']
const button = (label: string) =>
  root()
    .findAllByType('button')
    .find((n) => n.children.join('') === label)!
async function mount(onOpenExplorer?: () => void) {
  await act(async () => {
    renderer = create(
      <RegistryContext.Provider value={registry}>
        <ImportWorkspace basemap="none" cloudBase="https://example.org/data/lidar/" onOpenExplorer={onOpenExplorer} />
      </RegistryContext.Provider>,
    )
  })
}
async function importFiles(files: File[], label = 'Import LiDAR or processed layers') {
  const input = () => root().findByProps({ 'aria-label': label })
  act(() => {
    input().props.onChange({ target: { files, value: 'selected' } })
  })
  expect(input().props.disabled).toBe(true)
  // An invalid file has no registry update. Let React commit the local busy
  // state between checks instead of waiting for it inside one pending act.
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(input().props.disabled).toBe(false)
  })
}
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount())
  registry.dispose()
  registry = testRegistry()
  vi.clearAllMocks()
})

describe('import workspace interface', () => {
  it('checks the active crop or overview before offering it to the explorer', async () => {
    const open = vi.fn()
    await mount(open)
    const setView = async (pointCount: number, size: number, thinned: boolean) => {
      const file = new File([], 'plot.las')
      Object.defineProperty(file, 'size', { value: size })
      await act(() => {
        registry.set(importSessionAtom, {
          ...getImportSession(),
          point: { id: 'view', kind: 'file', file, name: file.name, epsg: 3157, pointCount, thinned },
        })
      })
    }
    await setView(2_000_001, 48 * 1024 ** 2, false)
    expect(button('Open in 3D explorer')).toBeUndefined()
    await setView(1_000_000, 65 * 1024 ** 2, false)
    expect(button('Open in 3D explorer')).toBeUndefined()
    await setView(2_000_000, 64 * 1024 ** 2, true)
    expect(JSON.stringify(renderer.toJSON())).toContain('sample of the survey')
    await act(() => button('Open in 3D explorer').props.onClick())
    expect(open.mock.calls).toEqual([[]])
  })

  it('imports, picks, searches, hides, changes opacity and restores a saved project', async () => {
    await mount()
    expect(mapProps().session.layers).toHaveLength(0)
    await importFiles([file('sat.geojson', features)])
    expect(getImportSession().layers).toHaveLength(1)
    const id = getImportSession().layers[0].id
    await act(async () => mapProps().onPick(id, 0))
    expect(mapProps().feature).toBe(0)
    expect(JSON.stringify(renderer.toJSON())).toContain('assigned_returns')
    await act(async () =>
      root()
        .findByProps({ 'aria-label': 'Search imported feature IDs' })
        .props.onChange({ target: { value: '1' } }),
    )
    expect(JSON.stringify(renderer.toJSON())).toContain('Features · 1')
    await act(async () =>
      root()
        .findByProps({ 'aria-label': 'Show sat.geojson' })
        .props.onChange({ target: { checked: false } }),
    )
    await act(async () =>
      root()
        .findAll((n) => typeof n.type === 'string' && n.props['aria-label'] === 'Opacity sat.geojson')[0]
        .props.onChange({ target: { value: '.35' } }),
    )
    expect(mapProps().session.layers[0]).toMatchObject({ visible: false, opacity: 0.35 })
    await act(async () => button('Save project').props.onClick())
    const saved = vi.mocked(downloadText).mock.calls.at(-1)![0]
    await act(async () => button('Clear session').props.onClick())
    expect(mapProps().session.layers).toHaveLength(0)
    await importFiles([new File([saved], 'lidar-project.pgmaps.json')], 'Restore LiDAR project')
    expect(mapProps().session.layers[0]).toMatchObject({ visible: false, opacity: 0.35 })
    expect(mapProps().feature).toBeNull()
    await act(async () => root().findByProps({ 'aria-label': 'Remove sat.geojson' }).props.onClick())
    expect(mapProps().session.layers).toHaveLength(0)
  })
  it('retains good layers after an invalid file and clears stale feature selection when removing a layer', async () => {
    await mount()
    await importFiles([file('sat.geojson', features), file('forainet.geojson', features)])
    expect(mapProps().session.layers).toHaveLength(2)
    const id = getImportSession().layers[1].id
    await act(async () => mapProps().onPick(id, 1))
    await importFiles([file('bad.geojson', { type: 'FeatureCollection', features: [] })])
    expect(mapProps().session.layers).toHaveLength(2)
    expect(JSON.stringify(renderer.toJSON())).toContain('1–200,000')
    await act(async () => root().findByProps({ 'aria-label': 'Remove forainet.geojson' }).props.onClick())
    expect(mapProps().feature).toBeNull()
    expect(mapProps().selected).toBe(getImportSession().layers[0].id)
    await act(async () => renderer.unmount())
    await mount()
    expect(mapProps().session.layers).toHaveLength(1)
  })
  it('uses streaming sources and drops their URLs from saved projects', async () => {
    await mount()
    await act(async () => button('BC sample EPT').props.onClick())
    expect(mapProps().session.point).toMatchObject({ kind: 'ept', url: 'https://example.org/data/lidar/ept.json' })
    expect(mapProps().view3d).toBe(true)
    await act(async () =>
      root()
        .findByProps({ 'aria-label': 'Streaming COPC or EPT URL' })
        .props.onChange({ target: { value: 'https://example.org/trees.copc.laz?token=test' } }),
    )
    await act(async () => button('Connect stream').props.onClick())
    expect(mapProps().session.point.kind).toBe('copc')
    await act(async () => button('Save project').props.onClick())
    const saved = vi.mocked(downloadText).mock.calls.at(-1)![0]
    expect(saved).not.toContain('token=test')
    await importFiles([new File([saved], 'project.pgmaps.json')], 'Restore LiDAR project')
    expect(mapProps().session.point).toBeNull()
    expect(mapProps().session.missingPoints).toEqual(['trees.copc.laz'])
    await act(async () =>
      root()
        .findByProps({ 'aria-label': 'Streaming COPC or EPT URL' })
        .props.onChange({ target: { value: 'https://example.org/unbounded.laz' } }),
    )
    await act(async () => button('Connect stream').props.onClick())
    expect(mapProps().session.point).toBeNull()
    expect(JSON.stringify(renderer.toJSON())).toContain('ordinary remote LAZ needs conversion')
    const status = () => root().findByProps({ role: 'status' }).children.join('')
    expect(status()).toMatch(/^URL streaming accepts/)
    expect(status()).not.toContain('Error:')
  })
  it('fills in the stream address from a LiDAR catalogue link', async () => {
    vi.stubGlobal('location', { search: '?copc=https%3A%2F%2Fexample.org%2Fa.copc.laz' })
    try {
      await mount()
      expect(root().findByProps({ 'aria-label': 'Streaming COPC or EPT URL' }).props.value).toBe(
        'https://example.org/a.copc.laz',
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('keeps direct survey metadata on its own connection when a source changes', async () => {
    await mount()
    await act(() =>
      root()
        .findByProps({ 'aria-label': 'Streaming COPC or EPT URL' })
        .props.onChange({ target: { value: 'https://example.org/trees.copc.laz' } }),
    )
    const survey = { scope: 'stream', evidence: { format: 'copc', points: 12345 } }
    await act(() => button('Connect stream').props.onClick())
    const first = getImportSession().point!.id
    await act(() => mapProps().onPointSurvey(first, survey))
    expect(getImportSession().point).toMatchObject({ id: first, survey })
    await act(() => button('BC sample EPT').props.onClick())
    await act(() => mapProps().onPointSurvey(first, survey))
    expect(getImportSession().point?.survey).toEqual({ scope: 'stream', evidence: { format: 'ept' } })
  })
  it('offers every shared CRS in the picker', async () => {
    await mount()
    const options = root()
      .findByProps({ 'aria-label': 'Imported layer CRS' })
      .findAllByType('option')
      .map((o) => o.props.value)
    for (const code of ['auto', 'EPSG:3005', 'EPSG:2955', 'EPSG:3156', 'EPSG:3158', 'EPSG:26910', 'EPSG:32610'])
      expect(options).toContain(code)
  })
  it('cancelling aborts the pending import instead of letting it run to the end', async () => {
    await mount()
    let finish: (value: ArrayBuffer) => void = () => {}
    const pending = new Promise<ArrayBuffer>((resolve) => {
      finish = resolve
    })
    const delayed = { name: 'delayed.geojson', size: 100, slice: () => new Blob(), arrayBuffer: () => pending }
    const abort = vi.spyOn(AbortController.prototype, 'abort')
    const digest = vi.spyOn(crypto.subtle, 'digest')
    await act(async () =>
      root()
        .findByProps({ 'aria-label': 'Import LiDAR or processed layers' })
        .props.onChange({ target: { files: [delayed], value: '' } }),
    )
    await act(async () => button('Cancel import').props.onClick())
    expect(abort).toHaveBeenCalled()
    await act(async () => {
      finish(new TextEncoder().encode(JSON.stringify(features)).buffer)
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    // The read finished after the cancel, but hashing and parsing never ran.
    expect(digest).not.toHaveBeenCalled()
    expect(mapProps().session.layers).toHaveLength(0)
    abort.mockRestore()
    digest.mockRestore()
  })

  it('does not resurrect a cleared session when an asynchronous import finishes', async () => {
    await mount()
    let finish: (value: ArrayBuffer) => void = () => {}
    const pending = new Promise<ArrayBuffer>((resolve) => {
      finish = resolve
    })
    const delayed = { name: 'delayed.geojson', size: 100, slice: () => new Blob(), arrayBuffer: () => pending }
    await act(async () =>
      root()
        .findByProps({ 'aria-label': 'Import LiDAR or processed layers' })
        .props.onChange({ target: { files: [delayed], value: '' } }),
    )
    await act(async () => button('Clear session').props.onClick())
    await act(async () => {
      finish(new TextEncoder().encode(JSON.stringify(features)).buffer)
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(mapProps().session.layers).toHaveLength(0)
  })
})
