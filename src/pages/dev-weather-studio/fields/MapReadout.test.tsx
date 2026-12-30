import { readFileSync } from 'node:fs'
import type { Map as MapLibre } from 'maplibre-gl'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { loadCamsReplay } from '../air/cams'
import { loadBcReplay } from '../forecast/replay'
import { preset, type StudioState } from '../studio'
import { MapReadout } from '../StudioMap'
import { useStudioLayers } from '../useStudioLayers'

const map = { on: vi.fn(), off: vi.fn() } as unknown as MapLibre
const point = { lng: -124.5, lat: 53 }
let view: ReactTestRenderer

function Probe({ state }: { state: StudioState }) {
  const { legend, secondaryLegend, frame, visibleFields, cams } = useStudioLayers(state, null, vi.fn(), vi.fn())
  return (
    <MapReadout
      map={map}
      point={point}
      legend={legend}
      secondaryLegend={secondaryLegend}
      frame={frame}
      volume={null}
      velocity={false}
      smoke={state.cams ? cams.frame : null}
      fields={visibleFields}
    />
  )
}

afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('pairs the BC smoke and forecast probes, removing only the unavailable or hidden scale', async () => {
  const cams = readFileSync(new URL('../air/cams-bc-20261229.json.gz', import.meta.url))
  const gem = readFileSync(new URL('../../../../public/weather-studio/gem-bc-20261229.json.gz', import.meta.url))
  const fetcher = vi.fn(async (url: string) => new Response(Uint8Array.from(url.includes('gem-bc') ? gem : cams)))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  await Promise.all([loadCamsReplay(), loadBcReplay()])
  const state = preset('smoke-replay')
  state.fields = { ...state.fields, scalar: 'temperature' }
  state.cams = 0.05
  await act(async () => {
    view = create(<Probe state={state} />)
  })
  const ramps = () => view.root.findAllByProps({ className: 'ws-ramp' }).map((node) => node.props['aria-label'])
  const reading = (units: string) => view.root.findAllByType('span').some((node) => node.children.join('') === units)
  expect(ramps()).toEqual([])
  expect(reading('1.1 µg/m³')).toBe(true)
  expect(reading('-3.3 °C')).toBe(true)
  act(() => view.root.findByProps({ 'aria-label': 'Expand legend' }).props.onClick())
  expect(ramps()).toEqual(['CAMS PM2.5 replay · µg/m³', 'Temperature · °C'])
  function update(patch: Partial<StudioState>) {
    act(() => view.update(<Probe state={{ ...state, ...patch }} />))
  }
  update({ fields: { ...state.fields, scalar: 'wind' }, level: 500 })
  expect(ramps()[1]).toBe('Wind at 500 hPa · km/h')
  expect(reading('43.2 km/h')).toBe(true)
  update({ fields: { ...state.fields, scalar: 'rain' }, accumulation: 3 })
  expect(ramps()[1]).toBe('Rainfall · 3 h · mm')
  expect(reading('0 mm')).toBe(true)
  update({ fields: { ...state.fields, scalar: 'rain' }, accumulation: 72 })
  expect(ramps()).toEqual(['CAMS PM2.5 replay · µg/m³'])
  expect(reading('0 mm')).toBe(false)
  update({ fields: { ...state.fields, opacity: 0, extremes: true } })
  expect(ramps()).toEqual(['CAMS PM2.5 replay · µg/m³'])
  update({ cams: 0 })
  expect(ramps()).toEqual(['Temperature · °C'])
  expect(reading('1.1 µg/m³')).toBe(false)
  expect(fetcher).toHaveBeenCalledTimes(2)
})
