import { useEffect, type ReactNode } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '@/App'
import { useImportSessionStore } from './imports/session'

// This test loads the real app routes and their lazy chunks from source.
const lazyTimeout = 30_000
const activity = vi.hoisted(() => ({ mapModule: vi.fn(), summary: vi.fn(), file: undefined as File | undefined }))
vi.mock('@/hooks/usePageIcon', () => ({ usePageIcon: () => undefined }))
vi.mock('@/components/map/mini-apps/MiniMapProvider', () => ({
  MiniMapProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/color-vision-preview', () => ({ ColorVisionPreview: () => null }))
vi.mock('@/components/ui/select', () => ({ AppSelect: () => null }))
vi.mock('@/components/map/useMapTable', () => ({ useMapTable: () => ({}) }))
vi.mock('@/components/layer-gallery/useLayerGallery', () => ({ useLayerGallery: () => ({}) }))
vi.mock('@/lib/webmcp', () => ({ useWebMCPTools: () => undefined }))
vi.mock('./LidarToolLayout', async () => ({
  LidarFrameProvider: (await import('./lidarFrame')).LidarFrameProvider,
  LidarToolLayout: ({ toolId }: { toolId: string }) => <div data-workspace={toolId} />,
}))
vi.mock('@/components/layout/Shell', () => ({ Shell: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ErrorBoundary', () => ({ ErrorBoundary: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/lib/siteWebMCP', () => ({ useSiteWebMCP: () => undefined }))
vi.mock('@/pages/Home', () => ({ default: () => null }))
vi.mock('@/components/ui/map-loader', () => ({ MapLoader: () => null }))
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false, isMobileViewport: () => false }))
vi.mock('./NativeLidarMap', () => {
  activity.mapModule()
  return { NativeLidarMap: () => null }
})
vi.mock('./NativeTransect', () => ({ NativeTransect: () => null }))
vi.mock('./TreeBenchmarks', () => ({ TreeBenchmarks: () => null }))
vi.mock('./TreeInspector', () => ({ TreeInspector: () => null }))
vi.mock('./LidarSidebar', () => ({ LidarSidebar: () => null }))
vi.mock('./LidarLegend', () => ({ LidarLegend: () => null }))
vi.mock('./LidarMapToolbar', () => ({ LidarMapToolbar: () => null }))
vi.mock('./comparisons/ModelComparisonWorkspace', () => ({ ModelComparisonWorkspace: () => null }))
vi.mock('./inventory/InventoryWorkspace', () => ({ InventoryWorkspace: () => null }))
vi.mock('./volume/VolumeWorkspace', () => ({ VolumeWorkspace: () => null }))
vi.mock('./useLidarSummary', () => ({
  useLidarSummary: (_base: string, enabled = true) => {
    activity.summary(enabled)
    return { summary: null, error: '', retrySummary: vi.fn() }
  },
}))
let session: ReturnType<typeof useImportSessionStore>
vi.mock('./imports/ImportWorkspace', () => ({
  ImportWorkspace: ({ onOpenExplorer }: { onOpenExplorer: () => void }) => {
    session = useImportSessionStore()
    return <button onClick={onOpenExplorer}>Open in 3D explorer</button>
  },
}))
vi.mock('./explorer/ExplorerWorkspace', () => ({
  ExplorerWorkspace: () => {
    session = useImportSessionStore()
    activity.file = session.get().point?.file
    return <div data-explorer />
  },
}))
vi.mock('@/pages/DevLidarRestoration', () => ({ default: () => <div data-restoration /> }))

let ui: ReactTestRenderer
const importedMapAtStartup = activity.mapModule.mock.calls.length > 0
let navigate: ReturnType<typeof useNavigate>
let path: string
function Location() {
  const go = useNavigate()
  const { pathname, search, hash } = useLocation()
  useEffect(() => {
    navigate = go
    path = pathname + search + hash
  })
  return null
}
async function mount(initial: string) {
  await act(async () => {
    ui = create(
      <MemoryRouter initialEntries={[initial]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Location />
        <App />
      </MemoryRouter>,
    )
  })
}
// The session, tool and selected panel can each suspend on a separate render.
const afterImports = (check: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => vi.dynamicImportSettled())
      check()
    },
    { timeout: lazyTimeout },
  )
const loaded = (props: Record<string, unknown>) =>
  afterImports(() => expect(ui.root.findAllByProps(props).length).toBeGreaterThan(0))
const tool = () => ui.root.findByProps({ triggerAriaLabel: 'LiDAR tool' })
const handoff = () => ui.root.findAllByType('button').find((b) => b.children.includes('Open in 3D explorer'))
beforeEach(() => {
  activity.mapModule.mockClear()
  activity.summary.mockClear()
  activity.file = undefined
  vi.stubGlobal('document', { title: '' })
  vi.stubGlobal('window', { location: { origin: 'https://example.test' }, dispatchEvent: vi.fn() })
})
afterEach(() => {
  act(() => ui.unmount())
  vi.unstubAllGlobals()
})

it(
  'opens the library and explorer without importing the analysis map or starting its controller',
  { timeout: lazyTimeout },
  async () => {
    expect(importedMapAtStartup).toBe(false)
    await mount('/dev/lidar')
    await loaded({ 'aria-label': 'LiDAR tool library' })
    expect(path).toBe('/dev/lidar/')
    const open = ui.root.findByProps({ 'aria-label': 'Open 3D explorer' })
    await act(async () => navigate(open.props.to))
    await loaded({ 'data-explorer': true })
    expect(tool().props.value).toBe('explorer')
    expect(path).toBe('/dev/lidar/explorer/')
    expect(document.title).toContain('3D explorer')
    expect(activity.mapModule).not.toHaveBeenCalled()
    expect(activity.summary).not.toHaveBeenCalled()
    await act(async () => navigate(-1))
    await loaded({ 'aria-label': 'LiDAR tool library' })
  },
)

it(
  'keeps the file picker hash during path normalization and reuses the current private file on navigation',
  { timeout: lazyTimeout },
  async () => {
    await mount('/dev/lidar/explorer#file=potree')
    await loaded({ 'data-explorer': true })
    expect(path).toBe('/dev/lidar/explorer/#file=potree')
    const file = new File(['test'], 'private.las')
    session.set({ layers: [], missingPoints: [], point: { id: 'test', name: file.name, kind: 'file', file } })
    await act(async () => tool().props.onValueChange('data'))
    await afterImports(() => expect(handoff()).toBeDefined())
    expect(path).toBe('/dev/lidar/data/')
    expect(activity.summary).toHaveBeenLastCalledWith(false)
    await act(async () => handoff()!.props.onClick())
    await loaded({ 'data-explorer': true })
    expect(path).toBe('/dev/lidar/explorer/#file=1')
    expect(activity.file).toBe(file)
    await act(async () => navigate(-1))
    await afterImports(() => expect(handoff()).toBeDefined())
    expect(session.get().point?.file).toBe(file)
    await act(async () => navigate('/dev/lidar/restoration'))
    await loaded({ 'data-restoration': true })
    await act(async () => navigate('/dev/lidar/explorer/'))
    await loaded({ 'data-explorer': true })
    expect(activity.file).toBeUndefined()
  },
)

it('preserves old analysis links and the separate restoration route', { timeout: lazyTimeout }, async () => {
  await mount('/dev/lidar/?view=canopy-density')
  await loaded({ 'data-workspace': 'canopy' })
  expect(path).toBe('/dev/lidar/canopy/?view=canopy-density')
  expect(activity.summary).toHaveBeenLastCalledWith(true)
  await act(async () => navigate('/dev/lidar/restoration'))
  await loaded({ 'data-restoration': true })
})
