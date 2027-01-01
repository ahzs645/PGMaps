import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { createStudy } from '../study'
import type { ContextData, DrawRequest, LngLat } from '../types'
import { useServices } from './index'

vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map: null, isLoaded: false }) }))
vi.mock('@/components/ui/map-layers', () => ({ MapCircleLayer: () => null, MapLineLayer: () => null }))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))

const centre: LngLat = [-122.8147, 53.8929]
const study = createStudy({
  site: siteRectangle(centre, 100, 100),
  baseline: [],
  proposed: [],
  floorHeightM: 3,
  corridor: null,
})
function point(properties: Record<string, unknown>): ContextData['stops'] {
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: centre }, properties }],
  }
}
const empty = { type: 'FeatureCollection' as const, features: [] }
const context: ContextData = {
  streets: empty,
  parks: empty,
  trees: empty,
  cycling: empty,
  stops: point({ StopID: 42, name: 'Test stop' }),
}
const onDraw = vi.fn<(r: DrawRequest) => void>()

function Probe({ active = true, drawing = false }: { active?: boolean; drawing?: boolean }) {
  const { panel, layers } = useServices({ study, context, active, unavailable: [], onDraw, drawing })
  return (
    <>
      {panel}
      {layers}
    </>
  )
}

let view: ReactTestRenderer
const button = (name: string) =>
  view.root.findAllByType('button').find((b) => b.children.includes(name) || b.props['aria-label'] === name)!
const markers = () => view.root.findByType(MapCircleLayer).props
afterEach(() => {
  if (view) act(() => view.unmount())
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('loads on opt-in, retries just one missing source and exports only the current radius', async () => {
  let fail = true
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('education_facilities'))
      return Response.json(point({ category: 'school_k12', name: 'Test school' }))
    if (url.includes('business_pois')) return Response.json(point({ retailService: true, name: 'A <shop> & café' }))
    if (url.includes('gtfs_summary'))
      return fail ? new Response('missing', { status: 404 }) : Response.json([{ stopId: '42', weekdayTrips: 30 }])
    throw Error('Unexpected source')
  })
  vi.stubGlobal('fetch', fetch)
  act(() => {
    view = create(<Probe />)
  })
  act(() => button('Nearby services').props.onClick())
  expect(fetch).not.toHaveBeenCalled()
  await act(async () => view.root.findByType(ToggleRow).props.onClick())
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(markers().layerOrder).toBe(36)
  expect(view.root.findByType(MapLineLayer).props.layerOrder).toBe(26)
  const rows = markers().data.features
  expect(rows[2].properties.weekday_calls).toBeNull()
  expect(markers().hoverHtml(rows[0].properties)).toContain('A &lt;shop&gt; &amp; café')
  fail = false
  await act(async () => button('Retry services').props.onClick())
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(markers().data.features[2].properties.weekday_calls).toBe(30)
  act(() => view.update(<Probe drawing />))
  expect(markers().interactive).toBe(false)
  act(() => view.update(<Probe />))
  act(() => button('Pick centre').props.onClick())
  const pick = onDraw.mock.calls[0][0]
  expect(pick.tool).toBe('place')
  act(() => pick.onFinish([[1, 0]]))
  expect(view.root.findAllByType(MapCircleLayer)).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).toContain('Outside the mapped records')
  act(() => button('Use site centre').props.onClick())
  act(() => view.root.findByProps({ type: 'range' }).props.onChange({ target: { value: '400' } }))
  act(() => button('Export services GeoJSON').props.onClick())
  const [text, name] = vi.mocked(downloadText).mock.calls[0]
  expect(name).toBe('urban-services-400m.geojson')
  const result = JSON.parse(text)
  expect(result.features).toEqual(markers().data.features)
  expect(result.metadata).toMatchObject({
    radius_m: 400,
    retail: 1,
    education: 1,
    matched_stops: 1,
    busiest_stop_calls: 30,
  })
  expect(fetch).toHaveBeenCalledTimes(4)
  act(() => view.update(<Probe active={false} />))
  expect(view.toJSON()).toBeNull()
})
