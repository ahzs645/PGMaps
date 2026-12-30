import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { loadForecast, type ForecastRun } from './forecast'
import { preset } from './studio'
import { useForecast, type ForecastRequest } from './useData'

vi.mock('./forecast', async (original) => ({
  ...(await original<typeof import('./forecast')>()),
  loadForecast: vi.fn(),
}))

it('keeps large Canadian downloads explicit, drops old fields immediately and restores a completed request after a city visit', async () => {
  const fetchRun = vi.mocked(loadForecast)
  const pacific = preset('cyclone').request
  const canadian: ForecastRequest = { model: 'hrdps_native', bounds: pacific.bounds }
  const requested = { ...canadian, downloadGrid: true, force: true }
  const run = { model: 'hrdps_native' } as ForecastRun
  let finish!: (result: ForecastRun) => void
  fetchRun
    .mockResolvedValueOnce({ model: 'replay' } as ForecastRun)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    .mockResolvedValueOnce(run)

  function Probe({ input, enabled }: { input: ForecastRequest; enabled: boolean }) {
    const result = useForecast(input, enabled, 'surface', 'wind')
    return <output>{result.run?.model ?? (result.loading ? 'loading' : 'empty')}</output>
  }
  let tree!: ReactTestRenderer
  const show = (input: ForecastRequest, enabled = true) =>
    act(async () => tree.update(<Probe input={input} enabled={enabled} />))
  const state = () => tree.root.findByType('output').children[0]
  try {
    await act(async () => {
      tree = create(<Probe input={pacific} enabled />)
    })
    expect(state()).toBe('replay')
    await show(canadian)
    expect(state()).toBe('empty')
    expect(fetchRun).toHaveBeenCalledTimes(1)
    await show(requested)
    expect(state()).toBe('loading')
    await show(canadian)
    expect(fetchRun.mock.calls[1][2]?.aborted).toBe(true)
    await act(async () => finish(run))
    expect(state()).toBe('empty')
    const retry = { ...requested }
    await show(retry)
    expect(state()).toBe('hrdps_native')
    await show(pacific, false)
    expect(state()).toBe('empty')
    await show(retry)
    expect(state()).toBe('hrdps_native')
    await show({ ...canadian })
    expect(state()).toBe('empty')
    expect(fetchRun).toHaveBeenCalledTimes(3)
  } finally {
    act(() => tree?.unmount())
    fetchRun.mockReset()
  }
})
