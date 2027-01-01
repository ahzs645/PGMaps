import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { RIDE_DEFAULT_CONDITIONS } from '@/pages/dev-ski-hills/rideEngines'
import { CONDITION_TIMES, CONDITION_WEATHER, type Conditions } from '@/lib/engines/conditions'
import { RideWeather } from '../src/ski/RideSettings'

type Input = {
  accessibilityLabel: string
  selectedValue: string | number
  children: ReactNode
  onValueChange(value: string | number): void
}
const choices = vi.hoisted(() => new Map<string, Input>())
vi.mock('@expo/ui', () => ({
  FieldGroup: { Section: ({ children }: { children: ReactNode }) => children },
  ListItem: () => null,
  Picker: Object.assign(
    (input: Input) => {
      choices.set(input.accessibilityLabel, input)
      return input.children
    },
    { Item: ({ label }: { label: string }) => label },
  ),
}))

it('passes the website’s light, weather and visibility to the ride without replacing other choices', () => {
  let conditions: Conditions = RIDE_DEFAULT_CONDITIONS
  const render = () => {
    choices.clear()
    return renderToStaticMarkup(
      createElement(RideWeather, {
        conditions,
        changeConditions(next) {
          conditions = next
        },
      }),
    )
  }
  const labels = render()
  for (const { label } of [...CONDITION_TIMES, ...CONDITION_WEATHER]) expect(labels).toContain(label)
  expect(choices.get('Light')?.selectedValue).toBe('now')
  expect(choices.get('Visibility')?.selectedValue).toBe(RIDE_DEFAULT_CONDITIONS.visibilityKm)
  choices.get('Light')!.onValueChange('stated:dusk')
  render()
  choices.get('Visibility')!.onValueChange(25)
  render()
  choices.get('Clouds')!.onValueChange(0.45)
  render()
  choices.get('Weather')!.onValueChange('snow')
  render()
  expect(conditions).toEqual({
    sun: { kind: 'stated', id: 'dusk' },
    visibilityKm: 25,
    weather: 'snow',
    cloudCover: 0.45,
  })
  expect(choices.has('Clouds')).toBe(false)
  choices.get('Weather')!.onValueChange('clear')
  render()
  expect(choices.get('Clouds')?.selectedValue).toBe(0.45)
})
