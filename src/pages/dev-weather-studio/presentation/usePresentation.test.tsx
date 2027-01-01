import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { preset } from '../studio'
import type { ReplayControls } from './types'
import { usePresentation } from './usePresentation'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

it('keeps a single-frame GFS presentation and its capture controls disabled until that time has a volume', () => {
  const state = preset('storm')
  state.request.model = 'gfs_native'
  state.volumeSource = 'forecast'
  function Panel({ loaded }: { loaded: boolean }) {
    const volume = loaded ? { time: '2026-12-29T03:00:00Z' } : null
    const layers = { singleProfile: true, clock: 'forecast', volume, times: [] } as unknown as ReplayControls['layers']
    return usePresentation({
      mode: 'storm',
      replay: { scene: 'storm', state, layers, playing: false, seek: vi.fn(), setPlaying: vi.fn() },
      map: null,
      stormCanvasRef: { current: null },
      volumeTime: volume?.time ?? null,
      title: 'GFS · Humidity',
      timeLabel: '03 UTC',
      attribution: 'NOAA',
      presenting: false,
      onPresent: vi.fn(),
    }).controls
  }
  let view!: ReactTestRenderer
  act(() => {
    view = create(<Panel loaded={false} />)
  })
  const disabled = () =>
    view.root
      .findAllByType('button')
      .filter((b) =>
        b.children.some(
          (text) => typeof text === 'string' && /Present this scene|Save PNG|Open clean output/.test(text),
        ),
      )
      .map((b) => !!b.props.disabled)
  try {
    expect(disabled()).toEqual([true, true, true])
    act(() => view.update(<Panel loaded />))
    expect(disabled()).toEqual([false, false, false])
    act(() => view.update(<Panel loaded={false} />))
    expect(disabled()).toEqual([true, true, true])
  } finally {
    act(() => view.unmount())
  }
})
