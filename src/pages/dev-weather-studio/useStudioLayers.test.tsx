import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { SceneCaption, sourceLines } from './Chrome'
import { useCamsHour } from './air/smoke'
import { buildRun, type ForecastSlice } from './forecast/run'
import { WIND_LEVELS, type ForecastModel, type ForecastRun } from './forecast/types'
import { isEstimated } from './storm/volume'
import { preset, type StudioState } from './studio'
import { HOUR, REPLAY_START } from './time'
import { useForecast } from './useData'
import { useStudioLayers, type StudioLayers } from './useStudioLayers'

vi.mock('./air', () => ({
  useAirStations: () => ({ status: { state: 'ready', message: 'BC stations', count: 1 } }),
}))
vi.mock('./air/smoke', async (original) => ({
  ...(await original<typeof import('./air/smoke')>()),
  useCamsHour: vi.fn(),
}))
vi.mock('./useData', async (original) => ({ ...(await original<typeof import('./useData')>()), useForecast: vi.fn() }))

const epoch = Date.UTC(2024, 10, 19)
const grid = { west: -130, east: -129, south: 44, north: 45, width: 2, height: 2 }
const values = (n: number) => new Float32Array(4).fill(n)

function forecast(model: ForecastModel, rate = 1) {
  const stepHours = model === 'replay' ? 3 : 1
  const missing = values(NaN)
  const wind = { u: values(3), v: values(4) }
  const winds = Object.fromEntries(WIND_LEVELS.map((level) => [level, wind])) as ForecastSlice['winds']
  const slices = Array.from({ length: 24 }, (_, i) => ({
    time: epoch + (i + 1) * stepHours * HOUR,
    winds,
    fields: {
      temperature: values(1),
      apparent: missing,
      pressure: values(1000),
      pressureAnomaly: missing,
      ivt: missing,
      gust: model === 'ecmwf_aifs025_single' ? missing : values(10),
      cape: missing,
      humidity: missing,
      snow: values(0),
      rain: values(0),
      precipitation: values(stepHours * rate),
      cloud: values(80),
    },
    cloudLayers: { low: missing, mid: missing, high: missing },
  }))
  return buildRun(
    { model, grid, stepHours, attribution: 'Model', sourceUrl: 'https://example.org', currentIndex: REPLAY_START },
    slices,
  )
}

let tree: ReactTestRenderer | undefined
function Probe({ state }: { state: StudioState }) {
  const layers = useStudioLayers(state, null, vi.fn(), vi.fn())
  return <SceneCaption state={state} layers={layers} sources={sourceLines(state, layers, 'utc')} onInfo={vi.fn()} />
}
function draw(state: StudioState, run: ForecastRun, hour = run.times[REPLAY_START]) {
  vi.mocked(useForecast).mockReturnValue({ run, loading: false, error: undefined })
  vi.mocked(useCamsHour).mockReturnValue(hour)
  act(() => {
    if (tree) tree.update(<Probe state={state} />)
    else tree = create(<Probe state={state} />)
  })
  return tree!.root.findByType(SceneCaption).props.layers as StudioLayers
}
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.clearAllMocks()
})

it('labels model data and mixed reports on Latest and timestamps the rendered frame for export', () => {
  const state = preset('cyclone')
  state.clock = 'latest'
  state.request = { ...state.request, model: 'gem_global' }
  const run = forecast('gem_global')
  expect(draw(state, run).shownTime).toBe(run.times[7])
  expect(tree!.root.findByType('b').children).toEqual(['Forecast'])
  const next = draw({ ...state, air: true }, run, run.times[8])
  expect(next.latestBadge).toBe('Mixed')
  expect(next.shownTime).toBe(run.times[8])
  expect(next.frame?.time).toBe(next.shownTime)
  expect(draw(state, run, run.times[23] + HOUR)).toMatchObject({ frame: null, legend: null, shownTime: null })
})

it('keeps both the stored GEM and CAMS frames off the Latest clock', () => {
  const state = preset('smoke-replay')
  const latest = draw({ ...state, air: true, clock: 'latest' }, forecast('gem_seamless'))
  expect(latest.cams.status.message).toContain('replay hidden')
  expect(latest.cams.frame).toBeNull()
  expect(latest.frame).toBeNull()
  expect(latest.legend).toBeNull()
  expect(latest.latestBadge).toBe('Observed')
})

it('removes an unavailable AIFS field from both title and legend while retaining the wind overlay', () => {
  const state = preset('cyclone')
  state.fields = { ...state.fields, scalar: 'gust' }
  expect(draw(state, forecast('replay')).legend?.label).toBe('Wind gusts')
  state.request = { ...state.request, model: 'ecmwf_aifs025_single' }
  const aifs = draw({ ...state }, forecast('ecmwf_aifs025_single'))
  expect(aifs.legend).toBeNull()
  expect(aifs.title).toBe('Wind at 10 m')
  expect(aifs.forecastWarning).toContain('Wind gusts unavailable')
  expect(sourceLines(state, aifs, 'utc')[0].warn).toBe(true)
  expect(state.fields.scalar).toBe('gust')
})

it('labels only complete map totals and estimates 3D echoes using the native model step', () => {
  const state = preset('cyclone')
  state.fields = { ...state.fields, scalar: 'precipitation', wind: 'off', isobars: false, centers: false }
  state.accumulation = 72
  const run = forecast('replay')
  const early = draw(state, run)
  expect(early.legend).toBeNull()
  expect(early.title).toBe('No forecast data')
  expect(early.forecastWarning).toContain('72 h unavailable')
  expect(draw({ ...state, times: { forecast: run.times[23] } }, run).title).toBe('Precipitation · 72 h')
  const storm: StudioState = { ...state, view: 'storm', volumeSource: 'forecast' }
  const { volume, title } = draw(storm, run)
  expect(title).toContain('3 h mean rate')
  if (!volume || !isEstimated(volume)) throw new Error('Missing 3D estimate')
  expect(volume.estimate.frame.fields.precipitation[0]).toBe(3)
  expect(volume.estimate.wind).toMatchObject({ provider: 'NOAA GFS', sourceUrl: run.sourceUrl })
  expect(draw({ ...storm, accumulation: 24 }, run).volume).toBe(volume)
})

it('distinguishes a dry hour and missing precipitation when cloud data exists', () => {
  const state = preset('jet')
  state.view = 'storm'
  state.request = { ...state.request, model: 'gem_global' }
  const dry = draw(state, forecast('gem_global', 0))
  expect(dry.title).toContain('1 h mean rate')
  expect(dry.forecastWarning).toBeNull()
  const missing = draw({ ...state }, forecast('gem_global', NaN))
  expect(missing.title).toContain('No rate data')
  expect(missing.forecastWarning).toContain('Precipitation rate unavailable')
})
