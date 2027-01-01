import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { footprintPlan, offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { SelectField } from '@/components/ui/form-field'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { createStudy } from '../study'
import type { DrawRequest, LngLat, SiteBuilding, UrbanScenario } from '../types'
import { MAX_BUILDINGS, readScenario } from '../validation'
import { buildingRows, drawPolygon, withBuilding } from './buildings'
import { PlanPanel } from './index'

// Tooltip positioning and animation need a browser. Exercise the actual fields and study calculations in Node.
vi.mock('@/components/ui/info-tip', () => ({ InfoTip: () => null }))
provideWindowTimers()

const origin: LngLat = [12, 49]
const site = siteRectangle(origin, 120, 100)
const library: SiteBuilding = {
  id: 'library',
  name: 'Library',
  source: 'Inventory',
  geometry: siteRectangle(offsetPoint(origin, 55, 0), 20, 10),
  use: 'Civic',
  floors: 3,
  heightM: 12,
  groundM: 556,
  year: 2016,
}
const outside = { ...library, id: 'outside', geometry: siteRectangle(offsetPoint(origin, 150, 0), 20, 10) }
const source = [library, outside]
const scenario: UrbanScenario = { site, baseline: source, proposed: source, corridor: null, floorHeightM: 3 }

describe('site inventory', () => {
  it('edits whole source footprints, preserving clipped-out records and the baseline', () => {
    const edited = withBuilding(scenario, { ...library, heightM: null })
    const study = createStudy(edited)
    const rows = buildingRows(edited, study, false)
    expect(rows).toHaveLength(1)
    expect(rows[0].change).toBe('edited')
    expect(rows[0].footprintM2).toBeCloseTo(150, 0)
    expect(rows[0].building).not.toHaveProperty('footprintM2')
    expect(rows[0].building.geometry).toBe(library.geometry)
    expect(edited.proposed[1]).toBe(outside)
    expect(edited.baseline).toBe(source)
    expect(buildingRows(edited, study, true)[0].building.heightM).toBe(12)
  })

  it('keeps a removed baseline building available for restoration by original id', () => {
    const removed = { ...scenario, proposed: [outside] }
    const row = buildingRows(removed, createStudy(removed), false)[0]
    expect(row.change).toBe('removed')
    const restored = withBuilding(removed, row.building)
    expect(restored.proposed).toEqual([outside, library])
    expect(buildingRows(restored, createStudy(restored), false)[0].change).toBe('unchanged')
  })

  it('closes an open drawing and rejects invalid footprints before clipping', () => {
    const corners = site.coordinates[0].slice(0, -1) as LngLat[]
    expect(drawPolygon(corners)).toEqual(site)
    expect(() => drawPolygon(corners.slice(0, 2))).toThrow(/three corners/)
    expect(() => drawPolygon([corners[0], corners[2], corners[1], corners[3]])).toThrow()
  })
})

let view: ReactTestRenderer
afterEach(() => {
  if (view) act(() => view.unmount())
})

function panel(baseline = false, accepted = true, onPlace?: (next: UrbanScenario) => void, current = scenario) {
  const onSelect = vi.fn()
  const onDraw = vi.fn<(request: DrawRequest) => void>()
  const onCommit = vi.fn((proposal: UrbanScenario) => {
    readScenario(proposal)
    return accepted
  })
  const onProposal = vi.fn()
  act(() => {
    view = create(
      <PlanPanel
        scenario={current}
        study={createStudy(current)}
        baseline={baseline}
        selectedId="library"
        colorMode="change"
        onColorMode={vi.fn()}
        onSelect={onSelect}
        onCommit={onCommit}
        onPlace={onPlace}
        onDraw={onDraw}
        onStreet={vi.fn()}
        onProposal={onProposal}
      />,
    )
  })
  const button = (name: string) => view.root.findAllByType('button').find((node) => node.children.includes(name))
  const click = (name: string) => act(() => button(name)!.props.onClick())
  const input = (label: string) => view.root.findAllByType('input').find((node) => node.props['aria-label'] === label)!
  return { click, button, input, onDraw, onSelect, onCommit, onProposal }
}

describe('site plan controls', () => {
  it('allows inspecting the section without changing the read-only baseline', () => {
    const { input, button, click, onCommit, onProposal } = panel(true)
    expect(button('Draw footprint')).toBeUndefined()
    expect(button('Delete building')).toBeUndefined()
    expect(input('Height')).toBeUndefined()
    act(() => input('Section cut').props.onChange({ target: { value: '74' } }))
    expect(input('Section cut').props.value).toBe(74)
    expect(onCommit).not.toHaveBeenCalled()
    click('Edit proposal')
    expect(onProposal).toHaveBeenCalledOnce()
  })

  it('commits numeric edits on blur and allows unknown height', () => {
    const { input, onCommit } = panel()
    act(() => input('Height').props.onChange({ target: { value: '' } }))
    expect(onCommit).not.toHaveBeenCalled()
    act(() => input('Height').props.onBlur())
    expect(onCommit.mock.calls[0][0].proposed[0]).toEqual({ ...library, heightM: null })
  })

  it('moves and redraws the selected record under its old ID without borrowing ground elevations', () => {
    const { click, onDraw, onCommit } = panel()
    click('Move')
    onDraw.mock.calls[0][0].onFinish([origin])
    const moved = onCommit.mock.calls[0][0].proposed[0]
    expect(moved).toMatchObject({ id: library.id, groundM: null, source: library.source })
    expect(footprintPlan(moved.geometry).origin).toEqual(origin)
    click('Redraw')
    const rectangle = siteRectangle(origin, 35, 18)
    onDraw.mock.calls[1][0].onFinish(rectangle.coordinates[0].slice(0, -1) as LngLat[])
    expect(onCommit.mock.calls[1][0].proposed[0]).toEqual({ ...library, geometry: rectangle, groundM: null })
  })

  it('rotates or deletes only the selected building and clears selection on delete', () => {
    const { click, onCommit, onSelect } = panel()
    click('Rotate')
    const rotated = onCommit.mock.calls[0][0].proposed
    expect(rotated[0].id).toBe(library.id)
    expect(rotated[0].geometry).not.toEqual(library.geometry)
    expect(rotated[1]).toBe(outside)
    click('Delete building')
    expect(onCommit.mock.calls[1][0].proposed).toEqual([outside])
    expect(onSelect).toHaveBeenCalledWith(null)
  })

  it('keeps site statistics independent of text search and change filters', () => {
    const { input, onCommit } = panel()
    const stats = () =>
      view.root
        .findByType('dl')
        .findAllByType('dd')
        .map((item) => item.children)
    const values = stats()
    act(() => input('Filter buildings').props.onChange({ target: { value: 'unmatched' } }))
    const empty = () =>
      view.root.findAllByType('p').some((node) => node.children.includes('No buildings match this search.'))
    expect(empty()).toBe(true)
    act(() => input('Filter buildings').props.onChange({ target: { value: 'CIVIC' } }))
    expect(empty()).toBe(false)
    const status = view.root.findAllByType(SelectField).find((field) => field.props.label === 'Filter by change')!
    act(() => status.props.onChange({ target: { value: 'edited' } }))
    expect(empty()).toBe(true)
    expect(stats()).toEqual(values)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('places and selects a sized block without changing the original collection', () => {
    const { click, onDraw, onSelect, onCommit } = panel()
    click('Place block')
    const [request] = onDraw.mock.calls[0]
    expect(request.tool).toBe('place')
    expect(() => request.onFinish([offsetPoint(origin, 180, 0)])).toThrow(/inside the site/)
    expect(onCommit).not.toHaveBeenCalled()
    request.onFinish([origin])
    const next = onCommit.mock.calls[0][0]
    const added = next.proposed[2]
    expect(added).toMatchObject({ heightM: null, floors: 4, use: 'Residential', source: 'Design' })
    expect(footprintPlan(added.geometry).width).toBeCloseTo(24)
    expect(next.baseline).toBe(source)
    expect(source).toHaveLength(2)
    expect(onSelect).toHaveBeenCalledWith(added.id, true)
  })

  it('copies dimensions without transplanting inventory evidence or selecting a rejected proposal', () => {
    const { click, onDraw, onSelect, onCommit } = panel(false, false)
    click('Duplicate')
    onDraw.mock.calls[0][0].onFinish([origin])
    const copied = onCommit.mock.calls[0][0].proposed[2]
    expect(copied).toMatchObject({ heightM: 12, floors: 3, use: 'Civic', source: 'Design' })
    expect(copied.id).not.toBe(library.id)
    expect(copied.year).toBeUndefined()
    expect(copied.groundM).toBeUndefined()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('returns an inventory limit error to drawing without changing the proposal, selection or corners', () => {
    const full = {
      ...scenario,
      proposed: [library, ...Array.from({ length: MAX_BUILDINGS - 1 }, (_, i) => ({ ...outside, id: String(i) }))],
    }
    const onPlace = vi.fn((next: UrbanScenario) => readScenario(next, full))
    const { click, onDraw, onSelect, onCommit } = panel(false, true, onPlace, full)
    click('Draw footprint')
    const points = site.coordinates[0].slice(0, -1) as LngLat[]
    const { onFinish } = onDraw.mock.calls[0][0]
    expect(() => onFinish(points)).toThrow(/1,000 footprints/)
    expect(points).toEqual(site.coordinates[0].slice(0, -1))
    expect(full.proposed).toHaveLength(MAX_BUILDINGS)
    expect(full.baseline).toBe(source)
    expect(onSelect).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('can retry a rejected placement and selects only after success, keeping field edits separate', () => {
    const onPlace = vi.fn((next: UrbanScenario) => {
      readScenario(next, scenario)
    })
    onPlace.mockImplementationOnce(() => {
      throw new Error('Choose another location.')
    })
    const { click, onDraw, input, onSelect, onCommit } = panel(false, true, onPlace)
    click('Duplicate')
    const { onFinish } = onDraw.mock.calls[0][0]
    expect(() => onFinish([origin])).toThrow('Choose another location.')
    expect(onSelect).not.toHaveBeenCalled()
    onFinish([offsetPoint(origin, 5, 0)])
    const proposal = onPlace.mock.calls[1][0]
    expect(proposal.proposed).toHaveLength(3)
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(proposal.proposed[2].id, true)
    expect(onCommit).not.toHaveBeenCalled()
    act(() => input('Height').props.onChange({ target: { value: '15' } }))
    act(() => input('Height').props.onBlur())
    expect(onCommit).toHaveBeenCalledOnce()
    expect(onPlace).toHaveBeenCalledTimes(2)
  })
})
