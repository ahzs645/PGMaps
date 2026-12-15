import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { MiniApps } from '../src/miniapps/MiniApps'
import type { SavedMiniApp } from '../src/miniapps/files'

type Container = { children?: ReactNode }
const mock = vi.hoisted(() => ({
  wrap: ({ children }: Container) => children ?? null,
  run: vi.fn(),
  press: new Map<string, () => void>(),
}))
vi.mock('@expo/ui', () => ({
  useNativeState: () => ({ set: vi.fn() }),
  FieldGroup: { Section: mock.wrap, SectionFooter: mock.wrap },
  Text: mock.wrap,
  TextInput: () => 'Manual URL',
  ListItem: ({
    children,
    onPress,
    supportingText,
  }: Container & { onPress?: () => void; supportingText?: ReactNode }) => {
    if (typeof children === 'string' && onPress) mock.press.set(children, onPress)
    return [children, supportingText]
  },
}))
vi.mock('react-native', () => ({ Alert: { alert: vi.fn() }, Keyboard: { dismiss: vi.fn() } }))
vi.mock('../src/components/native/Sheet', () => ({ Sheet: mock.wrap }))
vi.mock('../src/components/native/Supporting', () => ({ Supporting: mock.wrap }))
vi.mock('../src/components/native/DangerButton', () => ({ DangerButton: () => 'Remove from device' }))
vi.mock('../src/components/native/RowIcon', () => ({ RowIcon: () => null, ROW_ICONS: {} }))
vi.mock('../src/components/haptics', () => ({ haptic: {} }))
vi.mock('../src/miniapps/files', () => ({ importMiniApp: mock.run, sizeLabel: () => '200 MiB' }))
vi.mock('../src/miniapps/url', () => ({ fieldMiniMapUrl: (value: string) => value }))

it('goes directly to import or update for shared links and keeps the paste field in the library', () => {
  const url = 'https://example.org/private/Trails.zip?key=secret'
  const saved: SavedMiniApp = {
    key: 'local-copy',
    uri: 'local',
    bytes: 123,
    manifest: {
      id: 'trails',
      title: 'My trails',
      format: 'pgmaps-minimap-v2',
      attribution: 'Example',
      description: 'Trails',
      bounds: [-123, 53, -122, 54],
      layers: [],
    },
  }
  const render = (input: { url?: string; packageId?: string }) => {
    mock.press.clear()
    return renderToStaticMarkup(
      createElement(MiniApps, {
        ...input,
        rows: [saved],
        defaultKey: undefined,
        onIdle: vi.fn(),
        setRows: vi.fn(),
        close: vi.fn(),
        confirmRemove: vi.fn(),
      }),
    )
  }
  expect(render({})).toContain('Manual URL')
  const shared = render({ url })
  expect(shared).toContain('Import map')
  expect(shared).toContain('example.org')
  expect(shared).not.toMatch(/Open link|Manual URL|Remove from device|secret/)
  mock.press.get('Cancel')!()
  const update = render({ url, packageId: 'trails' })
  expect(update).toContain('Check for update')
  expect(update).toContain('My trails')
  expect(update).not.toMatch(/Open link|Manual URL|Remove from device|secret/)
  expect(mock.run).not.toHaveBeenCalled()
  mock.press.get('Check for update')!()
  expect(mock.run).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({ expectedId: 'trails' }))
})
