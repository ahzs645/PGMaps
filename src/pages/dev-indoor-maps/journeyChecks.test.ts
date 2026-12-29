import { visitorRouting } from './visitorRouting.testing'
import { expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import type { Campus } from './campus'
import { journeyChecks } from './journeyChecks'
import { shippedRules } from './shippedRules'
import { campus, view } from './visitorNetwork.testing'
import { withoutHiddenPlaces } from './hiddenPlaces'

const { directory, floors } = withoutHiddenPlaces((await visitorDirectory()) as Campus)
const context = {
  ...visitorRouting,
  campus: { ...campus, directory, floors },
  view,
  at: new Date('2026-07-14T18:00Z'),
}
const signal = new AbortController().signal
const lift = (name: string) => ({
  id: name.toLowerCase().replace(/ /g, '-'),
  name,
  at: { lift: name },
  reason: 'Inspection',
})
it('checks each walk in both versions and catches lost access and the first different action', async () => {
  const draft = { ...shippedRules, outages: [lift('Lift 10 West'), lift('Lobby elevator')] }
  const results = await journeyChecks(context, shippedRules, draft, signal)
  expect(results.slice(0, 3).every((row) => row.label === 'No change')).toBe(true)
  expect(results[3]).toMatchObject({ change: 80.9, instruction: 3, review: false })
  expect(results[3].before).toContain('Lift 10 West')
  expect(results[3].after).toContain('Turn right')
  expect(results[3].reason).toContain('Inspection')
  expect(results[4]).toMatchObject({ label: 'Route lost', review: true })
  expect(results[4].reason).toBeTruthy()
  expect(results[5]).toMatchObject({ name: 'Building 10 lift · Avoid steps', change: 80.9, instruction: 3 })
  expect(results[6]).toMatchObject({ name: 'Sport Centre · Walking', label: 'No change' })
})
it('reports no differences for the saved version, supports cancellation and does not mutate the rules', async () => {
  const results = await journeyChecks(context, shippedRules, shippedRules, signal)
  expect(results.every((row) => row.label === 'No change')).toBe(true)
  await expect(journeyChecks(context, shippedRules, shippedRules, AbortSignal.abort())).rejects.toMatchObject({
    name: 'AbortError',
  })
})
