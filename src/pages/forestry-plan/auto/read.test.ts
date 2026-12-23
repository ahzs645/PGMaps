import { expect, it } from 'vitest'
import { NO_CONNECTION, readBlockFacts, type Readers } from './read'

const block = {
  blockId: 'b',
  scheduleId: 's',
  shapeId: 'p',
  footprint: 'f',
  geometry: {
    type: 'Polygon' as const,
    coordinates: [
      [
        [-122.5, 54],
        [-122.49, 54],
        [-122.49, 54.005],
        [-122.5, 54],
      ],
    ],
  },
}
const unread = () => Promise.reject(Error('Not read'))
const readers = (fetch: Readers['fetch']): Readers => ({
  fetch,
  history: unread,
  access: unread,
  terrain: unread,
  heights: unread,
  readOn: '2026-12-23',
})

it('keeps nothing for a block whose reads never reached the services', async () => {
  await expect(
    readBlockFacts(
      block,
      readers(() => Promise.reject(TypeError('Failed to fetch'))),
    ),
  ).rejects.toThrow(NO_CONNECTION)
})

it('keeps what a service that answers says, with each part that failed named', async () => {
  const down = () => Promise.resolve(new Response('down', { status: 404 }))
  const facts = await readBlockFacts(block, readers(down))
  expect(facts.missing.map((m) => m.part)).toEqual(expect.arrayContaining(['place', 'inventory', 'relief', 'access']))
})
