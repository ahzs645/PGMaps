import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { MapFillLayer } from '@/components/ui/map-layers'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { createStudy } from '../study'
import type { LngLat, SiteBuilding } from '../types'
import { useSun } from './index'
import { studyShade, type ShadeInput, type ShadeResponse } from './shadows'

vi.mock('@/components/ui/map-layers', () => ({ MapFillLayer: () => null }))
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
  input!: ShadeInput
  onmessage!: (event: { data: ShadeResponse }) => void
  terminate = vi.fn()
  postMessage(input: ShadeInput) {
    this.input = input
    jobs.push(this)
  }
  respond() {
    act(() => this.onmessage({ data: { result: studyShade(this.input) } }))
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
    expect(jobs[0].input.sun.altitude).toBeGreaterThan(5)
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
})
