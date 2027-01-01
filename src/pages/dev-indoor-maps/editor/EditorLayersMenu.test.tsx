import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { RegistryProvider } from '@effect/atom-react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LayersHideAllButton, LayerSwitchGroup } from '@/components/map-layers/LayerTree'
import EditorLayersMenu from './EditorLayersMenu'

// A row's options open a popover, which needs a window; the tests pick from its list by name.
vi.mock('@/components/ui/action-menu', () => ({
  ActionMenu: ({ label, items }: { label: string; items: readonly unknown[] }) => (
    <button aria-label={label} data-items={items.filter(Boolean)} />
  ),
}))
vi.mock('@/components/ui/toolbar-popover', () => ({
  ToolbarPopover: ({ children }: { children: ReactNode }) => children,
}))

let page: ReactTestRenderer
const onOpen = vi.fn()
beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  })
  onOpen.mockClear()
})
afterEach(() => {
  act(() => page.unmount())
  vi.unstubAllGlobals()
})
const show = (open = false) =>
  act(() => {
    page = create(
      <RegistryProvider>
        <EditorLayersMenu step="offices" floor={{ open, onOpen }} />
      </RegistryProvider>,
    )
  })
const rows = () => page.root.findAllByType(LayerSwitchGroup).flatMap(({ props }) => props.layers)
const row = (name: string) => rows().find((layer) => layer.name === name)

it('starts with whole buildings and no floor open', () => {
  show()
  expect(row('Buildings').visible).toBe(true)
  expect(row('Signs').visible).toBe(true)
  expect(row('Open floor').visible).toBe(false)
})

it('takes the buildings off and remembers it', () => {
  show()
  act(() => row('Buildings').onVisibleChange(false))
  expect(row('Buildings').visible).toBe(false)
  act(() => page.unmount())
  show()
  expect(row('Buildings').visible).toBe(false)
})

it('asks the page to open and close a floor, also one that was picked', () => {
  show(true)
  expect(row('Open floor').visible).toBe(true)
  act(() => row('Open floor').onVisibleChange(false))
  expect(onOpen).toHaveBeenLastCalledWith(false)
  act(() => row('Open floor').onVisibleChange(true))
  expect(onOpen).toHaveBeenLastCalledWith(true)
})

it('hides and shows everything without opening a floor', () => {
  show()
  const all = () => page.root.findByType(LayersHideAllButton).props
  act(() => all().onToggle(false))
  expect(rows().some(({ visible }) => visible)).toBe(false)
  act(() => all().onToggle(true))
  expect(
    rows()
      .filter(({ visible }) => !visible)
      .map(({ name }) => name),
  ).toEqual(['Open floor'])
  expect(onOpen).not.toHaveBeenCalled()
})
