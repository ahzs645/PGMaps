import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { restorationLas } from '../../../tests/fixtures/restoration'
import { LidarToolLibrary } from './LidarToolLibrary'
import { ImportWorkspace } from './imports/ImportWorkspace'
import { RegistryContext } from '@effect/atom-react'
import { testRegistry } from '@/lib/state/testing'
import { importSessionAtom } from './imports/session'
import { LIDAR_TOOLS, toolPath } from './workspaceTools'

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
vi.mock('./imports/ImportMap', () => ({ ImportMap: () => null }))
vi.mock('./imports/ImportSidebar', () => ({ ImportSidebar: () => null }))

let registry = testRegistry()
const getImportSession = () => registry.get(importSessionAtom)
let ui: ReactTestRenderer
afterEach(() => {
  act(() => ui.unmount())
  registry.dispose()
  registry = testRegistry()
})

it('provides one BC entry and both explorer file pickers without requiring an attached survey', () => {
  act(() => {
    ui = create(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <LidarToolLibrary />
      </MemoryRouter>,
    )
  })
  const links = ui.root.findAllByType('a').map((a) => a.props.href)
  for (const tool of LIDAR_TOOLS) expect(links).toContain(toolPath(tool.id))
  expect(links.filter((link) => link.startsWith('/dev/lidar/explorer/'))).toEqual([
    '/dev/lidar/explorer/',
    '/dev/lidar/explorer/#file=1',
    '/dev/lidar/explorer/#file=potree',
  ])
  const text = JSON.stringify(ui.toJSON())
  expect(text).toContain('.pgmaps')
  expect(text).toContain('Open survey file')
  expect(text).not.toContain('Revelstoke')
})

const button = (label: string) => ui.root.findAllByType('button').find((b) => b.children.includes(label))
function mount() {
  const onOpenExplorer = vi.fn()
  act(() => {
    ui = create(
      <RegistryContext.Provider value={registry}>
        <ImportWorkspace basemap="none" cloudBase="https://example.test/lidar/" onOpenExplorer={onOpenExplorer} />
      </RegistryContext.Provider>,
    )
  })
  return onOpenExplorer
}
async function importLas(epsg: number) {
  const file = new File([new Uint8Array(restorationLas({ epsg }))], 'private-plot.las')
  act(() => {
    ui.root
      .findByProps({ 'aria-label': 'Import LiDAR or processed layers' })
      .props.onChange({ target: { files: [file], value: 'selected' } })
  })
  await act(async () => {
    await vi.waitFor(() => expect(getImportSession().point?.file).toBe(file))
  })
  return file
}

it('retains a supported LAS in the tab across tool switches and passes no file data to navigation', async () => {
  const onOpenExplorer = mount()
  expect(button('Open in 3D explorer')).toBeUndefined()
  const input = ui.root.findByProps({ 'aria-label': 'Import LiDAR or processed layers' })
  const hint = ui.root.findByProps({ id: input.props['aria-describedby'] })
  expect(hint.findAllByType('strong').map((node) => node.children.join(''))).toEqual(['.pgmaps', '3D explorer'])
  const file = await importLas(3157)
  expect(input.props['aria-describedby']).toBeUndefined()
  const open = button('Open in 3D explorer')!
  expect(open.props.disabled).toBe(false)
  expect(ui.root.findByProps({ id: open.props['aria-describedby'] }).findByType('strong').children.join('')).toBe(
    'From Import & data',
  )
  act(() => open.props.onClick())
  expect(onOpenExplorer.mock.calls).toEqual([[]])
  act(() => ui.unmount())
  mount()
  expect(getImportSession().point?.file).toBe(file)
  expect(button('Open in 3D explorer')).toBeDefined()
  act(() => button('Remove points')!.props.onClick())
  expect(button('Open in 3D explorer')).toBeUndefined()
})

it('keeps unsupported coordinate systems and streams in Import & data', async () => {
  mount()
  await importLas(3857)
  expect(button('Open in 3D explorer')).toBeUndefined()
  expect(JSON.stringify(ui.toJSON())).toContain('BC Albers or UTM')
  act(() => ui.unmount())
  mount()
  expect(button('Open in 3D explorer')).toBeUndefined()
  await importLas(3005)
  expect(button('Open in 3D explorer')).toBeDefined()
  act(() => button('BC sample EPT')!.props.onClick())
  expect(button('Open in 3D explorer')).toBeUndefined()
})
