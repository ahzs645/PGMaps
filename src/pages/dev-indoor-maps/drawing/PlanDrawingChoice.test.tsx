import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { RegistryContext } from '@effect/atom-react'
import { afterEach, expect, it, vi } from 'vitest'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { testRegistry } from '@/lib/state/testing'

vi.mock('../photos/photoServer', () => ({ serverAt: 'https://photos.test' }))
const { PlanDrawingChoice } = await import('./PlanDrawingChoice')

const drawing = {
  version: 1,
  floor: '1',
  layers: { walls: [[0, 0, 100, 0]] },
  differences: { drawing: [], model: [] },
  toleranceCm: 15,
}
let page: ReactTestRenderer | undefined
afterEach(() => act(() => page?.unmount()))

/** The choice, with a server that keeps these files. */
async function show(floor: string | undefined, files: Record<string, unknown>) {
  const fetch = vi.fn((url: string) => {
    const file = files[url.split('/').at(-1)!]
    return Promise.resolve({ ok: !!file, status: file ? 200 : 404, json: () => Promise.resolve(file) })
  })
  const registry = testRegistry({ fetch })
  const draw = (at?: string) => (
    <RegistryContext.Provider value={registry}>
      <PlanDrawingChoice floor={at} dark={false} />
    </RegistryContext.Provider>
  )
  await act(async () => {
    page = create(draw(floor))
  })
  return { fetch, words: () => JSON.stringify(page!.toJSON()) }
}
const choose = (mode: string) => act(async () => page!.root.findByType(SegmentedControl).props.onChange(mode))

it('is not there where the server keeps no drawing', async () => {
  const { words } = await show('1', {})
  expect(words()).toBe('null')
})

it('asks for a floor only once somebody wants to see it, and says how near counts as the same', async () => {
  const { fetch, words } = await show('1', { 'index.json': { floors: ['1'] }, '1.json': drawing })
  expect(fetch).toHaveBeenCalledTimes(1)
  await choose('differences')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(words()).toContain('Drawing only')
  expect(words()).toContain('Ours only')
  expect(words()).toMatch(/within.*15.*cm/)
})

it('tells when the open floor has no drawing, and when no floor is open', async () => {
  const { words } = await show('5', { 'index.json': { floors: ['1'] } })
  await choose('over')
  expect(words()).toContain('no drawing of this floor')
  act(() => page!.unmount())
  const none = await show(undefined, { 'index.json': { floors: ['1'] } })
  await choose('over')
  expect(none.words()).toContain('Move closer')
})
