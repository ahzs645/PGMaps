import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { createStudy } from '../study'
import type { LngLat, SiteBuilding } from '../types'
import { useSun } from './index'
import { groundExposure, type ExposureInput, type ExposureResult } from './exposure'
import { studyShade, type ShadeInput, type ShadeResult } from './shadows'

provideWindowTimers()

vi.mock('@/components/ui/map-layers', () => ({ MapFillLayer: () => null, MapCircleLayer: () => null }))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))

const centre: LngLat = [-122.8, 53.9]
const building: SiteBuilding = {
  geometry: siteRectangle(centre, 10, 10),
  heightM: null,
  floors: null,
  id: 'home',
  name: 'Home',
  use: null,
  source: 'Test',
}
const study = createStudy({
  site: siteRectangle(centre, 100, 100),
  baseline: [building],
  proposed: [{ ...building, floors: 3 }],
  floorHeightM: 3,
  corridor: null,
})

const jobs: Job[] = []
class Job {
  input!: ShadeInput | ExposureInput
  onmessage!: (event: { data: { result: ShadeResult | ExposureResult } }) => void
  terminate = vi.fn()
  postMessage(input: ShadeInput | ExposureInput) {
    this.input = input
    jobs.push(this)
  }
  respond() {
    const result = 'samples' in this.input ? groundExposure(this.input) : studyShade(this.input)
    act(() => this.onmessage({ data: { result } }))
  }
}

function Probe({ active = true, baseline = false }: { active?: boolean; baseline?: boolean }) {
  const { panel, layers } = useSun({ study, active, baseline })
  return (
    <>
      {panel}
      {layers}
    </>
  )
}
let view: ReactTestRenderer
function begin() {
  vi.useFakeTimers()
  vi.stubGlobal('Worker', Job)
  act(() => {
    view = create(<Probe />)
  })
  act(() => view.root.findByProps({ 'aria-label': 'Sun and shade' }).props.onClick())
}
const wait = (ms = 200) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })
const toggle = () => act(() => view.root.findByType(ToggleRow).props.onClick())
const layers = () => view.root.findAllByType(MapFillLayer)
const message = () => JSON.stringify(view.toJSON())

afterEach(() => {
  if (view) act(() => view.unmount())
  jobs.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('urban sun controls', () => {
  it('runs on demand and exports only the current scenario and sun direction', () => {
    begin()
    wait()
    expect(jobs).toHaveLength(0)
    toggle()
    wait()
    expect('sun' in jobs[0].input && jobs[0].input.sun.altitude).toBeGreaterThan(5)
    act(() =>
      view.root
        .findAllByType('button')
        .find((b) => b.children.includes('Manual'))!
        .props.onClick(),
    )
    expect(jobs[0].terminate).toHaveBeenCalled()
    jobs[0].respond()
    expect(layers()).toHaveLength(0)
    wait()
    jobs[1].respond()
    expect(layers()[0].props).toMatchObject({ interactive: false, layerOrder: 25 })
    act(() => view.root.findByType(TextButton).props.onClick())
    const [text] = vi.mocked(downloadText).mock.calls[0]
    const exported = JSON.parse(text)
    expect(exported.features).toEqual(layers()[0].props.data.features)
    expect(exported.metadata).toMatchObject({
      scenario: 'Proposal',
      sun_azimuth_deg: 225,
      local_time: null,
      heights_estimated: 1,
    })
    act(() => view.update(<Probe baseline />))
    expect(layers()).toHaveLength(0)
    wait()
    jobs[2].respond()
    expect(message()).toContain('No usable heights')
    expect(layers()).toHaveLength(0)
  })

  it('shows bounded errors and suppresses night, invalid and inactive results', () => {
    begin()
    toggle()
    wait(13000)
    expect(jobs[0].terminate).toHaveBeenCalled()
    expect(message()).toContain('timed out')
    const changeTime = (value: string) =>
      act(() => view.root.findByProps({ type: 'range' }).props.onChange({ target: { value } }))
    changeTime('0')
    wait()
    expect(message()).toContain('below the horizon')
    changeTime('780')
    act(() => view.root.findByProps({ type: 'date' }).props.onChange({ target: { value: '' } }))
    wait()
    expect(message()).toContain('Check the date')
    expect(jobs).toHaveLength(1)
    act(() => view.root.findByProps({ type: 'date' }).props.onChange({ target: { value: '2026-06-21' } }))
    wait()
    expect(jobs).toHaveLength(2)
    act(() => view.update(<Probe active={false} />))
    expect(jobs[1].terminate).toHaveBeenCalled()
    jobs[1].respond()
    expect(layers()).toHaveLength(0)
    expect(view.toJSON()).toBeNull()
  })

  const click = (label: string) =>
    act(() =>
      view.root
        .findAllByType('button')
        .find((b) => b.children.some((child) => typeof child === 'string' && child.trim() === label))!
        .props.onClick(),
    )
  const slider = () => view.root.findByProps({ type: 'range' }).props
  const setDate = (value: string) =>
    act(() => view.root.findByProps({ type: 'date' }).props.onChange({ target: { value } }))

  it('steps the selected sun after the current projection settles and stops on collapse', () => {
    begin()
    toggle()
    click('June 21')
    expect(message()).toContain('Sun path')
    expect(message()).toContain('Daylight')
    click('Play daylight')
    const start = slider().value
    wait(1800)
    expect(slider().value).toBe(start)
    expect(jobs).toHaveLength(1)
    jobs[0].respond()
    wait(700)
    expect(slider().value).toBe(start + 30)
    click('Pause daylight')
    wait()
    jobs[1].respond()
    wait(2000)
    expect(slider().value).toBe(start + 30)
    click('Play daylight')
    act(() => view.root.findByProps({ 'aria-label': 'Sun and shade' }).props.onClick())
    wait()
    jobs[2].respond()
    wait(2000)
    expect(jobs).toHaveLength(3)
  })

  it('keeps both occurrences of a repeated hour distinct and skips spring gaps', () => {
    begin()
    toggle()
    setDate('2025-11-02')
    expect(slider().max).toBe(25 * 60 - 5)
    act(() => slider().onChange({ target: { value: '90' } }))
    expect(slider()['aria-valuetext']).toBe('01:30 (08:30 UTC)')
    act(() => slider().onChange({ target: { value: '150' } }))
    expect(slider()['aria-valuetext']).toBe('01:30 (09:30 UTC)')
    setDate('2025-03-09')
    expect(slider().max).toBe(23 * 60 - 5)
    act(() => slider().onChange({ target: { value: '120' } }))
    expect(slider()['aria-valuetext']).toBe('03:00')
  })

  it('cancels stale daily jobs and exports only the requested scenario and day', () => {
    begin()
    toggle()
    setDate('2026-06-21')
    click('Measure ground sun')
    wait()
    const first = jobs.find((job) => 'samples' in job.input)!
    click('Cancel ground sun')
    expect(first.terminate).toHaveBeenCalled()
    first.respond()
    expect(view.root.findAllByType(MapCircleLayer)).toHaveLength(0)
    click('Measure ground sun')
    wait()
    jobs[jobs.length - 1].respond()
    const points = view.root.findByType(MapCircleLayer).props.data
    expect(points.features.length).toBeGreaterThan(500)
    act(() => slider().onChange({ target: { value: '0' } }))
    expect(view.root.findByType(MapCircleLayer).props.data).toBe(points)
    click('Export sun points GeoJSON')
    click('Export sun by time CSV')
    const [[geo, filename], [csv, csvName]] = vi.mocked(downloadText).mock.calls
    expect(filename).toBe('urban-sun-points.geojson')
    expect(JSON.parse(geo)).toMatchObject({
      features: points.features,
      metadata: {
        scenario: 'Proposal',
        date: '2026-06-21',
        heights_estimated: 1,
        step_minutes: 10,
        min_elevation_deg: 5,
        target_hours: 2,
      },
    })
    expect(csvName).toBe('urban-sun-times.csv')
    expect(csv).toContain('sunlit_points')
    expect(csv).toContain('America/Vancouver')
    act(() => view.update(<Probe baseline />))
    expect(view.root.findAllByType(MapCircleLayer)).toHaveLength(0)
    expect(message()).not.toContain('Export sun points')
    click('Measure ground sun')
    wait()
    const pending = jobs[jobs.length - 1]
    setDate('2026-12-21')
    expect(pending.terminate).toHaveBeenCalled()
  })
})
