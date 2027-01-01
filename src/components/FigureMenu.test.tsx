import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { PopoverContent } from '@/components/ui/popover'

vi.mock('./FigureDialog', () => ({ FigureDialog: () => <p>dialog</p> }))
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: React.ReactNode }) => children,
  PopoverAnchor: () => null,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div role="menu">{children}</div>,
}))
import { FigureMenu } from './FigureMenu'

afterEach(() => vi.useRealTimers())
const build = () => {
  throw Error('Built before it was asked for')
}
const target = { closest: () => null, matches: () => false }
const mount = (disabled = false) => {
  let view!: ReactTestRenderer
  act(() => {
    view = create(
      <FigureMenu build={build} disabled={disabled}>
        <svg />
      </FigureMenu>,
    )
  })
  return {
    view,
    host: () => view.root.findAllByType('div')[0],
    items: () => view.root.findAllByProps({ role: 'menuitem' }),
  }
}
const click = (extra = {}) => ({
  target,
  clientX: 5,
  clientY: 5,
  preventDefault: vi.fn(),
  stopPropagation: vi.fn(),
  currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }) },
  ...extra,
})

it('opens the figure from a right-click and builds nothing before that', () => {
  const { view, host, items } = mount()
  expect(items()).toHaveLength(0)
  const mark = { ...target, focus: vi.fn() }
  const event = click({ target: mark })
  act(() => host().props.onContextMenu(event))
  expect(event.preventDefault).toHaveBeenCalled()
  act(() => items()[0].props.onClick())
  expect(mark.focus).not.toHaveBeenCalled()
  expect(items()).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).toContain('dialog')
})

it('returns keyboard focus to the chart on Escape and when handing off to the report dialog', () => {
  const { host, view, items } = mount()
  const mark = { ...target, matches: (selector: string) => selector === ':focus-visible', focus: vi.fn() }
  const open = () => act(() => host().props.onContextMenu(click({ target: mark })))
  open()
  act(() => view.root.findByType(PopoverContent).props.onEscapeKeyDown())
  expect(mark.focus).toHaveBeenCalledOnce()
  open()
  act(() => items()[0].props.onClick())
  expect(mark.focus).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(view.toJSON())).toContain('dialog')
})

it("leaves a mark's own right-click and a graph with no figure alone", () => {
  const { host, items } = mount()
  act(() => host().props.onContextMenu(click({ defaultPrevented: true })))
  expect(items()).toHaveLength(0)
  expect(mount(true).host().props.onContextMenu).toBeUndefined()
})

it('opens from a long press, not from a scroll', () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  const { host, items } = mount()
  const touch = { ...click(), pointerType: 'touch', isPrimary: true }
  act(() => host().props.onPointerDownCapture(touch))
  act(() => host().props.onPointerMoveCapture({ clientX: 5, clientY: 40 }))
  act(() => void vi.advanceTimersByTime(600))
  expect(items()).toHaveLength(0)
  act(() => host().props.onPointerDownCapture(touch))
  act(() => void vi.advanceTimersByTime(600))
  expect(items()).toHaveLength(1)
  vi.unstubAllGlobals()
})
