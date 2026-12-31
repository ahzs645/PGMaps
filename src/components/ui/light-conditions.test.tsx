import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Conditions } from '@/lib/engines/conditions'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { ConditionsFields } from './light-conditions'
import { AppSelect } from './select'
import { StyledSelect } from './styled-select'

// Radix Select clears a timer through `window` when it unmounts (`src/lib/testing/windowTimers.ts`).
provideWindowTimers()

const value: Conditions = { sun: { kind: 'page' }, weather: 'clear', cloudCover: 0, visibilityKm: 12 }

describe('choosing the light and weather', () => {
  it('offers the page’s own light, times of day, dusk and night, the road view’s weather steps, and the page’s own visibility', () => {
    const change = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(<ConditionsFields value={value} onChange={change} pageLightLabel="Morning sun, the ride’s own" />)
    })
    const selects = view!.root.findAllByType(AppSelect)
    const labels = (i: number) => selects[i].props.options.map((option: { label: string }) => option.label)
    expect(labels(0)).toEqual([
      'Now',
      'Morning sun, the ride’s own',
      'Morning, 10:30',
      'Midday, 13:00',
      'Afternoon, 15:30',
      'Dusk',
      'Night',
    ])
    expect(labels(1)).toEqual(['Clear', 'Overcast', 'Rain', 'Snowing'])
    expect(labels(3)).toContain('12 km')
    const fields = view!.root.findAllByType(StyledSelect)
    act(() => fields[0].props.onValueChange('stated:night'))
    act(() => fields[1].props.onValueChange('snow'))
    expect(change.mock.calls[0][0].sun).toEqual({ kind: 'stated', id: 'night' })
    expect(change.mock.calls[1][0].weather).toBe('snow')
    act(() =>
      view!.update(<ConditionsFields value={{ ...value, weather: 'rain' }} onChange={change} pageLightLabel="Own" />),
    )
    expect(view!.root.findAllByType(StyledSelect)[2].props.disabled).toBe(true)
    act(() => view!.unmount())
  })

  it('says what now is at the place, only while now is chosen', () => {
    const place = { lng: -122.79, lat: 53.98 }
    const text = (view: ReturnType<typeof create>) => view.root.findAllByType('p').map((p) => p.children.join(''))
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <ConditionsFields
          value={{ ...value, sun: { kind: 'now' } }}
          onChange={vi.fn()}
          pageLightLabel="Own"
          place={place}
        />,
      )
    })
    expect(text(view!)[0]).toMatch(/^\d{2}:\d{2} there: /)
    act(() => view!.update(<ConditionsFields value={value} onChange={vi.fn()} pageLightLabel="Own" place={place} />))
    expect(text(view!)).toEqual([])
    act(() => view!.unmount())
  })

  it('offers a date with a time of day, keeps it for another time, and forgets it when cleared', () => {
    const place = { lng: -122.79, lat: 53.98 }
    const change = vi.fn()
    const at = (sun: Conditions['sun']) => (
      <ConditionsFields value={{ ...value, sun }} onChange={change} pageLightLabel="Own" place={place} />
    )
    let view: ReturnType<typeof create>
    act(() => {
      view = create(at({ kind: 'now' }))
    })
    const dates = () => view!.root.findAll((node) => node.type === 'input' && node.props.type === 'date')
    expect(dates()).toEqual([])
    act(() => view!.update(at({ kind: 'clock', time: '13:00' })))
    expect(dates()[0].props.value).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    act(() => dates()[0].props.onChange({ target: { value: '2026-06-21' } }))
    const june = change.mock.calls.at(-1)![0].sun
    expect(june).toEqual({ kind: 'clock', time: '13:00', date: '2026-06-21' })
    act(() => view!.update(at(june)))
    // Midsummer, near its highest at 54° N.
    expect(
      view!.root
        .findAllByType('p')
        .some((p) => /^13:00 there: the sun is 59° up in the south\.$/.test(p.children.join(''))),
    ).toBe(true)
    act(() => view!.root.findAllByType(StyledSelect)[0].props.onValueChange('clock:10:30'))
    expect(change.mock.calls.at(-1)![0].sun).toEqual({ ...june, time: '10:30' })
    act(() => dates()[0].props.onChange({ target: { value: '' } }))
    expect(change.mock.calls.at(-1)![0].sun).toEqual({ kind: 'clock', time: '13:00' })
    act(() => view!.unmount())
  })
})
