import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { Slider } from '@/components/ui/slider'
import { daylight, DEFAULT_VIEW } from './cityModel'
import { CurrentSun, SunDock } from './Dock'

const origin: [number, number] = [-122.746, 53.916]
const now = Date.parse('2026-12-29T20:48:53Z')
const day = daylight(now, origin)
const { actual } = day

function SunControls() {
  const [view, change] = useState(DEFAULT_VIEW)
  const preview = view.minute === null ? null : day.preview(view.minute)
  return (
    <>
      <CurrentSun actual={actual} preview={preview} />
      <SunDock light={preview ?? actual} preview={!!preview} change={change} />
    </>
  )
}

it('keeps Now on local time while previewing both ends of the slider and restores Live', () => {
  let screen!: ReactTestRenderer
  act(() => {
    screen = create(<SunControls />)
  })
  try {
    const slider = () => screen.root.findByType(Slider)
    const live = () => screen.root.findByType('button')
    const angles = () => screen.root.findAllByType('dd').map((el) => el.children.join(''))
    expect(slider().props.formatValue()).toBe('13:48')
    expect(angles()).toEqual(['12° above horizon'])
    expect(live().props['aria-pressed']).toBe(true)
    for (const minute of [1439, 0]) {
      act(() => slider().props.onValueChange([minute]))
      const time = minute === 0 ? '00:00' : '23:59'
      expect(slider().props.formatValue()).toBe(time)
      expect(screen.root.findByType('time').props.dateTime).toBe('2026-12-29T' + time)
      expect(angles()).toEqual(['12° above horizon', '56° below horizon'])
      expect(live().props['aria-pressed']).toBe(false)
    }
    act(() => live().props.onClick())
    expect(screen.root.findAllByType('time')).toHaveLength(0)
    expect(slider().props.value).toEqual([828])
    expect(angles()).toEqual(['12° above horizon'])
    expect(live().props['aria-pressed']).toBe(true)
  } finally {
    act(() => screen.unmount())
  }
})

it('preserves the direction close to the horizon and marks missing elevation unavailable', () => {
  let screen!: ReactTestRenderer
  act(() => {
    screen = create(<CurrentSun actual={{ ...actual, altitude: NaN }} preview={{ ...actual, altitude: -0.2 }} />)
  })
  try {
    expect(screen.root.findAllByType('dd').map((el) => el.children.join(''))).toEqual([
      'Unavailable',
      '<1° below horizon',
    ])
  } finally {
    act(() => screen.unmount())
  }
})

it('moves a held preview to the new Prince George day at local midnight in winter', () => {
  const midnight = Date.parse('2027-01-01T07:00:00Z')
  expect(daylight(midnight - 1, origin).actual).toMatchObject({ day: '2026-12-31', clock: '23:59' })
  expect(daylight(midnight, origin).actual).toMatchObject({ day: '2027-01-01', clock: '00:00' })
  expect(daylight(midnight, origin).preview(1439)).toMatchObject({ day: '2027-01-01', clock: '23:59' })
  const jan3 = Date.parse('2027-01-03T07:00:00Z')
  expect(daylight(jan3 - 1, origin).preview(0)).toMatchObject({ day: '2027-01-02', clock: '00:00', sunset: '17:01' })
  expect(daylight(jan3, origin).preview(0)).toMatchObject({ day: '2027-01-03', clock: '00:00', sunset: '17:02' })
})
