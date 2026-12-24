import { readFileSync } from 'node:fs'
import { selectIndoorJourney } from '@pgmaps/geo-toolkit/indoor'
import { describe, expect, it } from 'vitest'
import { shellHash } from './alignment'
import type { Floor, Place, Profile, Trip } from './campus'
import { campusJourney, OUTDOORS_OPEN, type CampusMapData, type Destination } from './campusJourney'
import { deckWalk } from './deckWalk'
import { entranceCandidates } from './entrances'
import proposal from './entrances.json'
import { facilityPlace } from './facilityRoutes'
import { createWalking } from './walking'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const network = createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json'))
// The basement of 10 is a section of its own, named by the visitor's opaque keys.
const [basement] = entranceCandidates(network).find((e) => e.room === '10-B500')!.localKeys!
const room = (name: string, floor: Floor): Place => ({
  key: name === '10-B500' ? basement : name,
  name,
  floor,
  description: '',
  local: [0, 0],
})
const campus = {
  network,
  outlineHash: shellHash,
  manifest: { schemaVersion: 1, id: 'unbc', revision: proposal.graph, outline: shellHash },
  directory: { pick: room },
  selectIndoorJourney,
} as unknown as CampusMapData
const go = (
  from: Destination,
  to: Destination,
  { profile = 'walk' as Profile, trip = undefined as Trip | undefined, outside = true } = {},
) => {
  const directions = () => (trip ? Promise.resolve(trip) : Promise.reject(Error('No supported campus link.')))
  return campusJourney({ view: { directions }, campus, from, to, profile, outside }, new AbortController().signal)
}
const { anchor } = network

describe('a walk between two outdoor stops', () => {
  it('opens on the floor of the deck and the upper doors, and stays drawn on every floor', async () => {
    const deck = (await go(anchor('P01'), anchor('L11'))).overview!
    expect(deck.drawnWalks.map((w) => [w.opens, w.levels])).toEqual([['2', []]])
    // The loop itself is on the ground, so its step leaves the floor alone.
    expect(Object.values(deck.sections).map((s) => s.opens)).toEqual([undefined, '2'])
    const stairs = (await go(anchor('W34'), anchor('L18'))).overview!
    expect(Object.values(stairs.sections).map((s) => s.opens)).toEqual(['1', '2', '2'])
    const ground = (await go(anchor('L07'), network.onEdge('e0102', network.curves.get('e0102')!.at(-1)!))).overview!
    expect(ground.drawnWalks[0].opens).toBeUndefined()
  })

  it('goes round the lecture theatre with the deck, at the measured length', async () => {
    const { segments } = deckWalk(network)!
    const trip = await go(anchor('W34'), anchor('L18'))
    const { drawnWalks, walks, sections } = trip.overview!
    for (const id of ['e0299', 'e0300', 'e0301', 'e0302'])
      for (const [x, y] of segments.get(id)!)
        for (const line of [drawnWalks[0].points, sections[2].points])
          expect(Math.min(...line.map((p) => Math.hypot(p[0] - x, p[1] - y))), id).toBeLessThan(1e-9)
    // The slope and the distance keep the measured trace.
    expect(walks[0]).toContainEqual(network.point('n0314'))
    expect(trip.metres).toBeCloseTo(94.8, 1)
    const back = await go(anchor('L18'), anchor('W34'))
    expect(back.metres).toBeCloseTo(trip.metres)
    expect(back.overview!.drawnWalks[0].points).toEqual([...drawnWalks[0].points].reverse())
  })
})

describe('two rooms joined only outside', () => {
  const [a, b] = [room('10-B500', 'B'), room('07-217', '1')]
  it('names the outdoor walk only where there is one', async () => {
    await expect(go(a, b, { outside: false })).rejects.toThrow('No supported campus link. ' + OUTDOORS_OPEN)
    await expect(go(a, room('99-100', '1'), { outside: false })).rejects.toThrow(/^No supported campus link\.$/)
    expect((await go(a, b)).steps.some((s) => s.message.includes('via 10-B500 · Basement'))).toBe(true)
  })
  it.each(['nosteps', 'strict'] as const)('never offers it for %s', async (profile) => {
    await expect(go(a, b, { outside: false, profile })).rejects.toThrow(/^No supported campus link\.$/)
  })
})

describe('the length of a trip by its steps', () => {
  const sum = (steps: { metres?: number }[]) => steps.reduce((all, s) => all + (s.metres ?? 0), 0)
  const trip = (metres: (number | undefined)[]): Trip => ({
    line: [],
    metres: 27.4,
    warnings: [],
    show: () => {},
    steps: ['Start near A', 'Take 6 steps down 1 m on Floor 1.', 'Take the lift up 5.4 m to Floor 2.', 'Arrive'].map(
      (message, i) => ({ floor: '1', message, metres: metres[i] }),
    ),
  })
  it('gives each climb its own share, and nothing when the visitor measured no steps', async () => {
    const ask = (metres: (number | undefined)[]) =>
      go(room('a', '1'), room('b', '2'), { outside: false, trip: trip(metres) })
    const { steps } = await ask([20, 1.5, 0, 0])
    expect(sum(steps)).toBeCloseTo(27.4)
    expect([steps[0].metres, steps[3].metres]).toEqual([20, 0])
    expect(steps[1].metres).toBeCloseTo(1.8, 1)
    expect(steps[2].metres).toBeCloseTo(5.6, 1)
    expect(sum((await ask([])).steps)).toBe(0)
  })
  it('counts the stairs of the Sport Centre', async () => {
    const stairs = await go(facilityPlace(network, '14-WEIGHTS')!, facilityPlace(network, '14-304')!)
    expect(sum(stairs.steps)).toBeCloseTo(stairs.metres)
  })
})
