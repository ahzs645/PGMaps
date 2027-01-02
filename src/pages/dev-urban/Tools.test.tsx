import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DialogShell, type DialogShellProps } from '@/components/ui/dialog-shell'
import { ResultRow } from '@/components/ui/result-list'
import { URBAN_GROUPS } from '@/components/dev/DevCard'
import { devEntries } from '../dev-library/entries'
import { StudioTools } from './Tools'
import { urbanViews } from './views'

// Only the portal requires a browser. Exercise the shared controls and links.
vi.mock('@/components/ui/dialog-shell', () => ({
  DialogShell: ({ open, trigger, toolbar, children, footer }: DialogShellProps) =>
    open ? (
      <>
        {toolbar}
        {children}
        {footer}
      </>
    ) : (
      trigger
    ),
}))

let panel: ReactTestRenderer
const onView = vi.fn()
const focusSearch = vi.fn()
const open = () => act(() => panel.root.findByType(DialogShell).props.onOpenChange(true))
const input = () => panel.root.findByType('input')
const search = (value: string) => act(() => input().props.onChange({ target: { value } }))
const views = () => panel.root.findAllByType(ResultRow).map((row) => row.props.title)
const links = () => panel.root.findAllByType('a').filter((link) => link.props.href !== '/dev')
const paths = () => links().map((link) => link.props.href)
const resultNodes = [
  { focus: vi.fn(), click: vi.fn() },
  { focus: vi.fn(), click: vi.fn() },
]

beforeEach(() => {
  act(() => {
    panel = create(<StudioTools view="plan" onView={onView} />, {
      createNodeMock: () => ({
        focus: focusSearch,
        querySelectorAll: () => resultNodes.slice(0, views().length + links().length),
      }),
    })
  })
  open()
})
afterEach(() => {
  act(() => panel.unmount())
  vi.clearAllMocks()
})

it('finds each view and each distinct new-tab tool by name', () => {
  expect(input().props['aria-label']).toBe('Find a tool')
  expect(views()).toEqual(urbanViews.map(({ label }) => label))
  expect(new Set(paths()).size).toBe(links().length)
  const destinations = links().map((link) => [link.children[0], link.props.href])
  for (const link of panel.root.findAllByType('a')) {
    expect(link.props).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' })
  }
  for (const [label, href] of destinations) {
    search(label)
    expect(paths()).toContain(href)
  }
  for (const { label } of urbanViews) {
    search(label)
    expect(views()).toEqual([label])
  }
})

it.each([
  ['site diagram', '/dev/site-diagram'],
  ['traffic', '/dev/traffic'],
  ['bike parking', '/dev/bike-parking'],
  ['cloudburst', '/dev/cloudburst'],
  ['indoor', '/dev/indoor-maps'],
  ['city access', '/dev/access'],
  ['sidewalks', '/dev/sidewalks'],
  ['massing', '/dev/site-diagram'],
])('finds the city tool for “%s”', (term, href) => {
  search(term)
  expect(paths()).toContain(href)
})

it('finds every Dev library page by its title, listed in the studio or not', () => {
  for (const { title, href, urban } of devEntries) {
    if (href === '/dev/urban') continue
    search(title)
    const targets = urban?.map((tool) => tool.href ?? href) ?? [href]
    expect(paths().some((path) => targets.includes(path))).toBe(true)
  }
})

it('matches phrases, aliases and accents across visible groups', () => {
  search('  STREET—section ')
  expect(views()).toEqual(['Street design'])
  expect(links()).toHaveLength(0)
  search('shadows')
  expect(views()).toEqual(['Site plan', 'Urban scan'])
  search('services')
  expect(views()).toEqual(['Urban scan'])
  expect(paths()).toContain('/score-builder')
  search('elevation')
  expect(views()).toEqual(['Landform'])
  expect(paths()).toContain('/dev/viewshed/terrain')
  search('Lidár')
  expect(paths()).toEqual(['/dev/lidar/buildings/', '/dev/lidar/canopy/', '/dev/lidar/transects/'])
  search('line of sight')
  expect(views()).toEqual(['Urban scan'])
  search('drainage')
  expect(views()).toContain('Landform')
  expect(onView).not.toHaveBeenCalled()
})

it('clears empty results and restores all choices when reopening after a switch', () => {
  search('submarine')
  expect(panel.root.findAllByType('nav')).toHaveLength(0)
  expect(panel.root.findByProps({ role: 'status' }).children[0]).toMatch(/No tools match/)
  act(() => panel.root.findByProps({ 'aria-label': 'Clear search' }).props.onClick())
  expect(focusSearch).toHaveBeenCalledOnce()
  expect(views()).toHaveLength(4)
  search('sightlines')
  act(() => panel.root.findByType(ResultRow).props.onClick())
  expect(onView).toHaveBeenCalledWith('scan')
  expect(panel.root.findByType(DialogShell).props.open).toBe(false)
  open()
  expect(input().props.value).toBe('')
  expect(panel.root.findAllByType('section')).toHaveLength(URBAN_GROUPS.length)
})

it('keeps Tab and composition native and activates only a sole result from the field', () => {
  const preventDefault = vi.fn()
  const press = (key: string, isComposing = false) =>
    input().props.onKeyDown({ key, nativeEvent: { isComposing }, preventDefault })
  search('shadows')
  press('Tab')
  press('Enter', true)
  expect(preventDefault).not.toHaveBeenCalled()
  press('ArrowUp')
  expect(resultNodes[1].focus).toHaveBeenCalledOnce()
  press('Enter')
  expect(resultNodes[0].focus).toHaveBeenCalledOnce()
  expect(resultNodes[0].click).not.toHaveBeenCalled()
  search('street section')
  press('Enter')
  expect(resultNodes[0].click).toHaveBeenCalledOnce()
})

it('opens a single matching section and keeps exact names at the view level', () => {
  const onPanel = vi.fn()
  act(() => panel.update(<StudioTools view="plan" onView={onView} onPanel={onPanel} />))
  for (const [term, view, key] of [
    ['sightlines', 'scan', 'sightlines'],
    ['site constraints', 'scan', 'constraints'],
    ['walking', 'scan', 'travel'],
    ['compare areas', 'scan', 'areas'],
    ['growth', 'scan', 'growth'],
    ['multiple streets', 'plan', 'corridor'],
    ['utilities', 'street', 'utilities'],
    ['catchment', 'landform', 'drainage'],
    ['street on plan', 'plan', 'corridor'],
  ]) {
    search(term)
    act(() => panel.root.findByType(ResultRow).props.onClick())
    expect(onPanel).toHaveBeenLastCalledWith(view, key)
    open()
  }
  search('SITE—PLAN')
  act(() => panel.root.findByType(ResultRow).props.onClick())
  expect(onView).toHaveBeenCalledWith('plan')
})
