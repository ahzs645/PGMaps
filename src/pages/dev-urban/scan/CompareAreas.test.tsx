import { SelectField } from '@/components/ui/form-field'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { downloadText } from '@/lib/download'
import { parseCsvRecords } from '@/lib/parseCsv'
import type { UrbanScenario } from '../types'
import type { ComparisonArea } from './areas'
import { compareAreas, type AreaInput, type AreaReport } from './areaReport'
import { CompareAreas } from './CompareAreas'

provideWindowTimers()

vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))

const west = siteRectangle([-122.75, 53.91], 100, 100)
const east = siteRectangle([-122.73, 53.91], 100, 100)
const initial: UrbanScenario = {
  site: west,
  baseline: [],
  proposed: [
    {
      id: 'home',
      name: 'House',
      source: 'Design',
      geometry: siteRectangle([-122.75, 53.91], 20, 20),
      heightM: 9,
      floors: null,
      use: 'Residential',
    },
  ],
  floorHeightM: 3,
  corridor: null,
}

const onSite = vi.fn()

function Workspace({ scenario }: { scenario: UrbanScenario }) {
  const [areas, setAreas] = useState<ComparisonArea[]>([])
  return <CompareAreas scenario={scenario} areas={areas} onAreas={setAreas} onSite={onSite} />
}

let view: ReactTestRenderer
let jobs: WorkerStub[]

class WorkerStub {
  onmessage!: (event: { data: { result: AreaReport } }) => void
  input!: AreaInput
  terminate = vi.fn()
  postMessage(input: AreaInput) {
    this.input = input
    jobs.push(this)
  }
  complete() {
    this.onmessage({ data: { result: compareAreas(this.input) } })
  }
}

afterEach(() => {
  act(() => view.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const button = (name: string) => view.root.findAllByType('button').find((item) => item.props['aria-label'] === name)!
const click = (name: string) => act(() => button(name).props.onClick())
const update = (scenario: UrbanScenario) => act(() => view.update(<Workspace scenario={scenario} />))
const submit = (name: string) => {
  const form = view.root.findByType('form')
  act(() => form.findByType('input').props.onChange({ target: { value: name } }))
  act(() => form.props.onSubmit({ preventDefault: vi.fn() }))
}
function nextJob() {
  act(() => {
    vi.advanceTimersByTime(200)
  })
  return jobs[jobs.length - 1]
}

function start() {
  vi.useFakeTimers()
  vi.stubGlobal('Worker', WorkerStub)
  jobs = []
  act(() => {
    view = create(<Workspace scenario={initial} />)
  })
  click('Compare areas')
  submit('West')
}

describe('Compare areas', () => {
  it('saves, renames, compares, exports and restores distinct boundaries', () => {
    start()
    expect(view.root.findAllByType('form')).toHaveLength(0)
    update({ ...initial, site: east })
    submit(' west ')
    expect(JSON.stringify(view.toJSON())).toContain('already in use')
    submit('East')
    click('Rename East')
    submit('East bank')
    act(() => nextJob().complete())
    act(() => view.root.findByType(SelectField).props.onChange({ target: { value: 'Buildings' } }))
    expect(
      view.root
        .findAllByType('td')
        .filter((td) => !td.props.colSpan)
        .map((td) => td.children.join('')),
    ).toEqual(['0', '1', '+1', '0', '0', '0'])
    click('Download areas CSV')
    click('Download areas GeoJSON')
    const [[csv, csvName], [geoJson, geoName]] = vi.mocked(downloadText).mock.calls
    expect(csvName).toBe('urban-areas.csv')
    expect(geoName).toBe('urban-areas.geojson')
    expect(parseCsvRecords(csv).find((row) => row.Current === 'yes')?.Area).toBe('East bank')
    expect(JSON.parse(geoJson).features[0].geometry).toEqual(west)
    click('Show West on map')
    expect(onSite).toHaveBeenCalledWith(west)
    update(initial)
    expect(button('Show West on map')).toBeUndefined()
    click('Remove East bank')
    click('Remove West')
    expect(view.root.findAllByType('table')).toHaveLength(0)
  })

  it('discards superseded work and withholds old downloads until the latest scenario is ready', () => {
    start()
    const first = nextJob()
    update({ ...initial, floorHeightM: 4 })
    expect(first.terminate).toHaveBeenCalled()
    act(() => first.complete())
    expect(button('Download areas CSV').props.disabled).toBe(true)
    act(() => nextJob().complete())
    expect(button('Download areas CSV').props.disabled).toBe(false)
    update({ ...initial, proposed: [] })
    expect(button('Download areas GeoJSON').props.disabled).toBe(true)
    act(() => nextJob().complete())
    click('Download areas GeoJSON')
    const [[geoJson]] = vi.mocked(downloadText).mock.calls
    expect(JSON.parse(geoJson).features[0].properties.proposed_buildings).toBe(0)
    click('Compare areas')
    update(initial)
    nextJob()
    expect(jobs).toHaveLength(3)
  })
})
