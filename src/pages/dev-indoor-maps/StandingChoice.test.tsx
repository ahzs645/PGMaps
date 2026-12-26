import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { RegistryProvider } from '@effect/atom-react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CheckboxField } from '@/components/ui/form-field'
import { StandingChoice } from './StandingChoice'

let page: ReactTestRenderer
beforeEach(() => {
  const kept = new Map<string, string>()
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
const show = (editing?: 'signs' | 'fences') =>
  act(() => {
    page = create(
      <RegistryProvider>
        <StandingChoice editing={editing} />
      </RegistryProvider>,
    )
  })
const switches = () => page.root.findAllByType(CheckboxField).map(({ props }) => [props.label, props.checked])

it('leaves signs, fences and trees out until they are turned on, and remembers it', () => {
  show()
  expect(switches()).toEqual([
    ['Signs', false],
    ['Fences', false],
    ['Trees', false],
  ])
  act(() => page.root.findAllByType(CheckboxField)[0].props.onCheckedChange(true))
  const after = [
    ['Signs', true],
    ['Fences', false],
    ['Trees', false],
  ]
  expect(switches()).toEqual(after)
  act(() => page.unmount())
  show()
  expect(switches()).toEqual(after)
})

it('has no switch for what is being edited', () => {
  show('signs')
  expect(switches()).toEqual([
    ['Fences', false],
    ['Trees', false],
  ])
})
