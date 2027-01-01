import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SelectField } from '@/components/ui/form-field'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { useSurface } from './SourcePanel'
import { loadSurface, type Surface } from './sources'
import type { BBox } from '../types'

vi.mock('./sources', async (original) => ({
  ...(await original<typeof import('./sources')>()),
  loadSurface: vi.fn(),
}))
provideWindowTimers()

const first: BBox = [-122.75, 53.9, -122.74, 53.91]
const second: BBox = [-122.8, 53.9, -122.78, 53.92]

function Probe({ bounds, active = true }: { bounds: BBox; active?: boolean }) {
  const { surface, sourcePanel } = useSurface(active, bounds)
  return <div data-name={surface?.name}>{sourcePanel}</div>
}

let app: ReactTestRenderer
function begin() {
  act(() => {
    app = create(<Probe bounds={first} />)
  })
  const select = app.root.findByType(SelectField)
  act(() => {
    select.props.onChange({ target: { value: 'regional' } })
  })
}
const current = () => app.root.findAllByType('div')[0].props['data-name']
const trigger = (name: string) =>
  act(() => {
    app.root
      .findAllByType('button')
      .find((btn) => btn.children.includes(name))!
      .props.onClick()
  })
const regional = (name: string): Surface => ({
  kind: 'regional',
  name,
  source: { elevationAt: () => 72 },
  datum: 'test metres',
  spacing: 10,
})

afterEach(() => {
  act(() => app.unmount())
  vi.mocked(loadSurface).mockReset()
})

describe('Terrain source lifecycle', () => {
  it('invalidates obsolete fetches and never paints an old extent or an implicit synthetic fallback', async () => {
    const loads: { signal: AbortSignal; resolve: (result: Surface) => void }[] = []
    vi.mocked(loadSurface).mockImplementation(
      (_bounds, signal) => new Promise((resolve) => loads.push({ signal, resolve })),
    )
    begin()
    expect(current()).toBeUndefined()
    act(() => {
      app.update(<Probe bounds={second} />)
    })
    expect(loads[0].signal.aborted).toBe(true)
    await act(async () => loads[0].resolve(regional('obsolete')))
    expect(current()).toBeUndefined()
    await act(async () => loads[1].resolve(regional('selected')))
    expect(current()).toBe('selected')
    act(() => {
      app.update(<Probe bounds={first} />)
    })
    expect(current()).toBeUndefined()
    act(() => {
      app.update(<Probe bounds={first} active={false} />)
    })
    expect(loads[2].signal.aborted).toBe(true)
    expect(loads).toHaveLength(3)
  })
  it('cancels on request and retries only when the user asks', async () => {
    vi.mocked(loadSurface)
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(regional('recovered'))
    begin()
    const signal = vi.mocked(loadSurface).mock.calls[0][1]
    trigger('Cancel')
    expect(signal.aborted).toBe(true)
    expect(current()).toBeUndefined()
    expect(loadSurface).toHaveBeenCalledTimes(1)
    await act(async () => {
      trigger('Retry')
    })
    expect(current()).toBe('recovered')
    expect(loadSurface).toHaveBeenCalledTimes(2)
  })
})
