import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { RegistryProvider } from '@effect/atom-react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CheckboxField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TheatreChoice } from './TheatreSeats'

let page: ReactTestRenderer
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  })
})
afterEach(() => {
  act(() => page.unmount())
  vi.unstubAllGlobals()
})
const show = () =>
  act(() => {
    page = create(
      <RegistryProvider>
        <TheatreChoice />
      </RegistryProvider>,
    )
  })
const choice = () => page.root.findByType(SegmentedControl).props
const offered = () => choice().options.map(({ value }: { value: string }) => value)

it('starts with the theatres’ steps, and remembers when they are flat', () => {
  show()
  expect([choice().value, offered()]).toEqual(['steps', ['flat', 'steps']])
  act(() => choice().onChange('flat'))
  act(() => page.unmount())
  show()
  expect(choice().value).toBe('flat')
})

it('has the seats too, and their tables, where the materials are real', () => {
  kept.set('pgmaps-campus-building-colours', 'real')
  show()
  expect([choice().value, offered()]).toEqual(['seats', ['flat', 'steps', 'seats']])
  const tables = () => page.root.findByType(CheckboxField).props
  act(() => tables().onCheckedChange(true))
  expect([choice().value, tables().checked]).toEqual(['seats', true])
  act(() => choice().onChange('steps'))
  expect(page.root.findAllByType(CheckboxField)).toEqual([])
})
