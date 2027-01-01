import { type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { createStudy } from '../study'
import { MAP_COLORS, styledBuildings } from '../style'
import type { SiteBuilding, LngLat, UrbanScenario } from '../types'
import { ComparePlans, PairedPlans } from './ComparePlans'
import { footprintPlans } from './plans'

vi.mock('@/components/ui/dialog-shell', () => ({
  DialogShell: ({
    open,
    onOpenChange,
    children,
    trigger,
  }: {
    open: boolean
    onOpenChange: (value: boolean) => void
    children: ReactNode
    trigger: ReactNode
  }) => (
    <div>
      <div onClick={() => onOpenChange(true)} data-testid="trigger">
        {trigger}
      </div>
      {open && <div role="dialog">{children}</div>}
    </div>
  ),
}))

const centre: LngLat = [-122.8, 53.9]
const rect = (x: number, y = 0, size = 10) => siteRectangle(offsetPoint(centre, x, y), size, size)
const site = rect(0, 0, 100)
site.coordinates.push(rect(0, -35).coordinates[0])
function building(id: string, x: number) {
  return { id, name: id, geometry: rect(x), floors: 1, heightM: null, source: 'Test', use: null } satisfies SiteBuilding
}
const unchanged = building('library', -30)
const courtyard = building('courtyard', -10)
courtyard.geometry.coordinates.push(rect(-10, 0, 4).coordinates[0])
const removed = building('warehouse', 10)
const moved = building('moved-out', 30)
const added = building('new', 48)
added.name = '<script>alert("unsafe")</script>'
const scenario: UrbanScenario = {
  site,
  baseline: [unchanged, courtyard, removed, moved],
  proposed: [unchanged, { ...courtyard, floors: 4 }, building(moved.id, 100), added],
  floorHeightM: 3,
  corridor: null,
}
const study = createStudy(scenario)

describe('fixed-scale footprint plans', () => {
  it('matches map colours and counts each edited ID once, including a move beyond the site', () => {
    const plans = footprintPlans(study, scenario)
    expect(plans.before).toHaveLength(4)
    expect(plans.after).toHaveLength(3)
    expect(plans.before.find((b) => b.id === moved.id)?.change).toBe('edited')
    expect(plans.after.some((b) => b.id === moved.id)).toBe(false)
    expect(plans.legend.map(({ label, count }) => [label, count])).toEqual([
      ['Unchanged', 1],
      ['Added', 1],
      ['Removed', 1],
      ['Edited', 2],
    ])
    const map = styledBuildings(study, scenario, false, 'change')
    for (const b of plans.after) {
      expect(b.color).toBe(map.data.features.find((f) => f.properties?.id === b.id)?.properties?.color)
    }
    expect(plans.before.find((b) => b.id === courtyard.id)?.paths).toEqual(
      plans.after.find((b) => b.id === courtyard.id)?.paths,
    )
  })

  it('preserves north, scale, separate polygon parts and courtyards', () => {
    const twin = {
      ...unchanged,
      geometry: { type: 'MultiPolygon' as const, coordinates: [rect(-20, 15).coordinates, rect(20, -15).coordinates] },
    }
    const s = { ...scenario, proposed: [twin] }
    const plans = footprintPlans(createStudy(s), s)
    const [north, south] = plans.after[0].paths
    expect(north).toMatch(/^M285,414/)
    expect(south).toMatch(/^M629,672/)
    expect(plans.bar?.label).toBe('20 m')
    expect(plans.site.match(/M/g)).toHaveLength(2)
    expect(plans.before.find((b) => b.id === courtyard.id)?.paths[0].match(/M/g)).toHaveLength(2)
  })

  it('exports separate site masks with no active content from building names', () => {
    const svg = renderToStaticMarkup(<PairedPlans plans={footprintPlans(study, scenario)} />)
    const ids = [...svg.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1])
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) expect(svg).toContain(`url(#${id})`)
    expect(svg.match(/clip-rule="evenodd"/g)).toHaveLength(2)
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg).toContain(MAP_COLORS.site)
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).not.toContain('<script>')
  })
})

let view: ReactTestRenderer
afterEach(() => {
  if (view) act(() => view.unmount())
  vi.unstubAllGlobals()
})

it('opens on demand with matching view boxes and keyboard control of the swipe', () => {
  let refresh: FrameRequestCallback
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    refresh = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const setAttribute = vi.fn()
  act(() => {
    view = create(<ComparePlans study={study} scenario={scenario} />, {
      createNodeMock: ({ props }) =>
        (props as { role?: string }).role === 'slider' ? { setAttribute } : { style: { setProperty: vi.fn() } },
    })
  })
  expect(view.root.findAllByProps({ role: 'slider' })).toHaveLength(0)
  act(() => view.root.findByProps({ 'data-testid': 'trigger' }).props.onClick())
  const sheets = view.root.findAllByType('svg').filter((svg) => svg.props.role === 'img')
  expect(sheets).toHaveLength(2)
  expect(sheets[0].props.viewBox).toBe(sheets[1].props.viewBox)
  const slider = view.root.findByProps({ role: 'slider' })
  expect(slider.props['aria-label']).toBe('Compare Existing and Proposed')
  const press = (key: string) =>
    act(() => {
      slider.props.onKeyDown({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() })
      refresh(0)
    })
  press('Home')
  expect(setAttribute).toHaveBeenCalledWith('aria-valuetext', '0% Existing, 100% Proposed')
  press('ArrowRight')
  expect(setAttribute).toHaveBeenCalledWith('aria-valuenow', '1')
  press('End')
  expect(setAttribute).toHaveBeenCalledWith('aria-valuetext', '100% Existing, 0% Proposed')
})
