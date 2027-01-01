import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle, summarizeBuildings } from '@pgmaps/geo-toolkit/planning'
import { parseCsvRecords } from '@/lib/parseCsv'
import { compareGround } from '../ground'
import { homeCapacity } from '../scan/analysis'
import { siteCsv } from '../scan/report'
import { createStudy } from '../study'
import type { SiteBuilding, UrbanScenario } from '../types'
import { readScenario } from '../validation'
import { BuildingEditor } from './BuildingEditor'
import { buildingRows, designBuilding, withBuilding } from './buildings'

const building: SiteBuilding = {
  id: 'hall',
  name: 'Hall',
  geometry: siteRectangle([12, 49], 10, 10),
  use: 'Commercial',
  heightM: 12,
  floors: 4,
  source: 'Inventory',
  year: 2014,
  groundM: 114,
}
const upper = { first: 3, last: 4, use: 'Residential' }
const site = siteRectangle([12, 49], 100, 100)

function Editor({ record, baseline }: { record: SiteBuilding; baseline: boolean }) {
  const [scenario, setScenario] = useState<UrbanScenario>({
    site,
    baseline: [record],
    proposed: [record],
    floorHeightM: 3,
    corridor: null,
  })
  return (
    <BuildingEditor
      scenario={scenario}
      row={buildingRows(scenario, createStudy(scenario), baseline)[0]}
      baseline={baseline}
      onSelect={vi.fn()}
      onSave={(next) => setScenario(readScenario(withBuilding(scenario, next), scenario))}
      onPlace={vi.fn()}
      onDraw={vi.fn()}
      onDelete={vi.fn()}
    />
  )
}

let view: ReactTestRenderer

function open(record = building, baseline = false) {
  act(() => {
    view = create(<Editor record={record} baseline={baseline} />)
  })
  const scenario = (): UrbanScenario => view.root.findByType(BuildingEditor).props.scenario
  const current = () => scenario().proposed[0]
  const click = (name: string) =>
    act(() =>
      view.root
        .findAllByType('button')
        .find((button) => button.props['aria-label'] === name)!
        .props.onClick(),
    )
  const input = (label: string) => view.root.findAllByType('input').find((field) => field.props['aria-label'] === label)
  const fill = (label: string, value: string) => {
    const field = input(label)!
    act(() => field.props.onChange({ target: { value } }))
    if (field.props.onBlur) act(() => field.props.onBlur())
  }
  const submit = () => act(() => view.root.findByType('form').props.onSubmit({ preventDefault: vi.fn() }))
  click('Floor uses')
  return { click, input, fill, submit, current, scenario }
}

afterEach(() => {
  if (view) act(() => view.unmount())
})

describe('floor assignments', () => {
  it('accepts ordered, inclusive ranges without replacing the default use or baseline', () => {
    const { fill, submit, current, scenario } = open()
    fill('First floor', '3')
    fill('Last floor', '4')
    fill('Floor use', ' Residential ')
    submit()
    fill('Floor use', 'Civic')
    submit()
    expect(current().floorUses).toEqual([{ first: 1, last: 1, use: 'Civic' }, upper])
    expect(current().use).toBe('Commercial')
    expect(scenario().baseline[0]).toBe(building)
    expect(JSON.stringify(view.toJSON())).toContain('Amber bands')
    fill('Last floor', '3')
    fill('Floor use', 'Education')
    submit()
    expect(JSON.stringify(view.toJSON())).toContain('assigned once')
    expect(current().floorUses).toHaveLength(2)
  })

  it('blocks shrinking or clearing the count until affected ranges are edited or cleared', () => {
    const { fill, click, submit, current } = open({ ...building, floorUses: [upper] })
    fill('Floors', '3')
    expect(JSON.stringify(view.toJSON())).toContain('has an assigned use')
    expect(current().floors).toBe(4)
    fill('Floors', '')
    expect(current().floors).toBe(4)
    click('Edit floors 3–4')
    fill('Recorded year', '2023')
    fill('Last floor', '3')
    submit()
    fill('Floors', '3')
    expect(current()).toMatchObject({ year: 2023, floors: 3, floorUses: [{ ...upper, last: 3 }] })
    click('Clear floor 3')
    fill('Floors', '')
    fill('Recorded year', '')
    expect(current()).toMatchObject({ year: null, floors: null })
    expect(current().floorUses).toBeUndefined()
  })

  it('keeps estimated floors unassigned and imported baseline ranges read-only', () => {
    const { input, fill } = open({ ...building, floors: null })
    expect(input('Floor use')).toBeUndefined()
    fill('Floors', '4')
    expect(input('Floor use')).toBeDefined()
    act(() => view.unmount())
    const baseline = open({ ...building, floorUses: [upper] }, true)
    expect(baseline.input('Recorded year')).toBeUndefined()
    expect(baseline.input('Floor use')).toBeUndefined()
    expect(view.root.findByType('ul').children).toHaveLength(1)
  })

  it('keeps ranges when duplicating but leaves recorded dates and ground measurements behind', () => {
    const { scenario, current } = open({ ...building, floorUses: [upper] })
    const copy = designBuilding(scenario(), building.geometry, current(), building.name)
    expect(copy.floorUses).toEqual([upper])
    expect(copy.floorUses).not.toBe(current().floorUses)
    expect(copy.year).toBeUndefined()
    expect(copy.groundM).toBeUndefined()
  })

  it('counts upper residential levels toward homes and assigns footprint to the ground-floor use', () => {
    const { scenario, fill, submit } = open()
    fill('First floor', '2')
    fill('Last floor', '3')
    fill('Floor use', 'Residential')
    submit()
    const study = createStudy(scenario())
    const existing = summarizeBuildings(study.baseline, study.areaM2, study.floorHeightM)
    const proposed = summarizeBuildings(study.proposed, study.areaM2, study.floorHeightM)
    expect(homeCapacity(proposed, 90)).toBe(2)
    const rows = parseCsvRecords(
      siteCsv({
        study,
        existing,
        proposed,
        ground: compareGround(study),
        context: null,
        existingAccess: null,
        proposedAccess: null,
        radiusM: 400,
        grossM2PerHome: 90,
      }),
    )
    const value = (name: string) => Number(rows.find((row) => row.Indicator === name)!.Proposed)
    expect(value('Buildings · Commercial')).toBe(1)
    expect(value('Buildings · Residential')).toBe(1)
    expect(value('Footprint · Residential')).toBe(0)
    expect(value('Footprint · Commercial')).toBeCloseTo(100)
    expect(value('Floor area · Residential')).toBeCloseTo(200)
    expect(value('Housing capacity')).toBe(2)
  })
})
