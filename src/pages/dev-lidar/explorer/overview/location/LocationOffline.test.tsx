import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { StyledSelect } from '@/components/ui/form-field'
import type { Cloud } from '../../cloud'
import { LocationInset } from './LocationInset'

provideWindowTimers()

vi.mock('./OnlineLocationMap', () => {
  throw new Error('Online map module unavailable')
})

it('keeps the location grid usable when the online map chunk cannot load', async () => {
  const cloud: Cloud = {
    id: '3792',
    label: 'Revelstoke',
    crs: 26911,
    origin: [402050, 5693542],
    size: 80,
    source: 'fixture',
    sourceCount: 1,
    positions: Float32Array.of(2, 4, 8),
    ids: Uint32Array.of(0),
    heightRange: [8, 8],
    models: [],
  }
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  let view!: ReactTestRenderer
  try {
    act(() => {
      view = create(<LocationInset cloud={cloud} />)
    })
    const choose = (value: string) =>
      act(() => view.root.findByType(StyledSelect).props.onChange({ target: { value } }))
    choose('map')
    await act(async () => vi.dynamicImportSettled())
    expect(view.root.findByProps({ role: 'status' }).children.join('')).toContain('Showing the offline grid')
    expect(view.root.findAllByProps({ 'data-location-grid': '' })).toHaveLength(1)
    choose('none')
    expect(view.root.findAllByProps({ role: 'status' })).toHaveLength(0)
    expect(view.root.findByType(StyledSelect).props.value).toBe('none')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    act(() => view?.unmount())
    report.mockRestore()
    vi.unstubAllGlobals()
  }
})
