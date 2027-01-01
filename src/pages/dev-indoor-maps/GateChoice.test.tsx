import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { RegistryProvider } from '@effect/atom-react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { GateOnMap } from './GateChoice'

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
        <GateOnMap />
      </RegistryProvider>,
    )
  })

it('has no gate where the materials are not real', () => {
  show()
  expect(page.toJSON()).toBeNull()
})
it('starts with the hours, and remembers what somebody chose', () => {
  kept.set('pgmaps-campus-building-colours', 'real')
  show()
  const choice = () => page.root.findByType(SegmentedControl).props
  expect(choice().value).toBe('hours')
  act(() => choice().onChange('shut'))
  act(() => page.unmount())
  show()
  expect(choice().value).toBe('shut')
})
