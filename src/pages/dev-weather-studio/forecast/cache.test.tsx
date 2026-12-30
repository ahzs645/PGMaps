import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useForecast, type ForecastRequest } from '../useData'
import { forecastGrids, retainForecastGrids } from './cache'
import { loadNative } from './native'
import { GFS_STEPS, type NativeJob } from './nativeGrid'
import { BC_REPLAY_BOUNDS } from './types'

const input: ForecastRequest = { model: 'hrdps_native', bounds: BC_REPLAY_BOUNDS }
const suspended: ForecastRequest = { model: 'replay', bounds: BC_REPLAY_BOUNDS }

function Viewer({ city = false }: { city?: boolean }) {
  useForecast(city ? suspended : input, !city, 'surface', 'wind')
  return null
}

afterEach(() => vi.unstubAllGlobals())

it('drops the shared cache only after the last studio closes, including a visit to the city', async () => {
  let first!: ReactTestRenderer
  let second!: ReactTestRenderer
  await act(async () => {
    first = create(<Viewer />)
    second = create(<Viewer />)
  })
  const original = forecastGrids()
  await act(async () => first.update(<Viewer city />))
  await act(async () => second.unmount())
  expect(forecastGrids()).toBe(original)
  await act(async () => first.update(<Viewer />))
  expect(forecastGrids()).toBe(original)
  await act(async () => first.unmount())
  expect(forecastGrids()).not.toBe(original)
  expect(forecastGrids()).toEqual({ live: new Map() })
})

it('retains the cache through same-turn remounts and ignores repeated cleanup', async () => {
  const release = retainForecastGrids()
  const initial = forecastGrids()
  release()
  const close = retainForecastGrids()
  release()
  await Promise.resolve()
  expect(forecastGrids()).toBe(initial)
  close()
  await Promise.resolve()
  expect(forecastGrids()).not.toBe(initial)
})

it('prevents a late native reader from seeding a later visit', async () => {
  let finish!: () => void
  vi.stubGlobal(
    'Worker',
    class {
      terminate = vi.fn()
      onmessage!: (event: unknown) => void
      postMessage({ grid }: NativeJob) {
        finish = () => {
          const data = new Float32Array(grid.width * grid.height)
          const slices = Array.from({ length: GFS_STEPS }, () => ({ pressure: data, u: data, v: data, ranges: {} }))
          this.onmessage({ data: { slices } })
        }
      }
    },
  )
  const close = retainForecastGrids()
  const pending = loadNative(BC_REPLAY_BOUNDS, 'surface')
  close()
  await Promise.resolve()
  const nextClose = retainForecastGrids()
  try {
    finish()
    expect((await pending).model).toBe('gfs_native')
    expect(forecastGrids().native).toBeUndefined()
    const fresh = loadNative(BC_REPLAY_BOUNDS, 'surface')
    finish()
    expect(await fresh).toBe(forecastGrids().native?.run)
  } finally {
    nextClose()
  }
})
