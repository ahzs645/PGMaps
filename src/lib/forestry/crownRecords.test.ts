import { describe, expect, it } from 'vitest'
import { treesWith } from '@/lib/trees/treeRecord'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import { buildLiveScene } from '@/lib/engines/liveScene'
import { crownStand, type Crown } from './forestScene'
import { crownTrees } from './crownRecords'

const SITE: [number, number] = [-121.02, 40.05]
const shape = {
  reach: new Float32Array(8).fill(1.1),
  branches: new Float32Array(24).fill(0.9),
  samples: 96,
}
const crowns: Crown[] = Array.from({ length: 400 }, (_, i) => {
  const [east, north] = [(i % 20) * 9 - 88.37, Math.floor(i / 20) * 9 - 91.13]
  const [base, height, width] = [12.5 + (i % 7), 10 + (i % 25), 3 + (i % 4)]
  return i % 2 ? [east, north, base, height, width, shape] : [east, north, base, height, width]
})
const DATUM = 1450
const flights = [
  crownTrees(SITE, DATUM, { days: ['2018-07-12'], trees: crowns.slice(0, 300) }),
  crownTrees(SITE, DATUM, { days: ['2021-11-22', '2021-11-24', '2021-11-25'], trees: crowns }),
]

describe('a survey’s crowns as the shared record', () => {
  it('keeps each date’s own trees and days, and names no species or state', () => {
    expect(flights.map((set) => set.length)).toEqual([300, 400])
    expect(flights.map((set) => set.at(0).surveyed!.length)).toEqual([1, 3])
    expect(flights[1].at(1)).toMatchObject({
      foot: DATUM + crowns[1][2],
      height: crowns[1][3],
      crownWidth: crowns[1][4],
      crownFrom: 'measured',
      crownShape: shape,
      species: null,
      state: null,
      found: 'detected',
    })
    expect(flights[1].at(0).crownShape).toBeNull()
  })

  it('gives back the crowns it was read from, so the page’s stand can be made from it unchanged', () => {
    const again = Array.from({ length: 400 }, (_, i): Crown => {
      const tree = flights[1].at(i)
      const { east, north, height, crownShape } = tree
      const [base, width] = [tree.foot! - DATUM, tree.crownWidth!]
      return crownShape ? [east, north, base, height, width, crownShape] : [east, north, base, height, width]
    })
    expect(again).toEqual(crowns)
  })

  it('takes a simulated death as a rule’s, which an engine then stands as a snag', () => {
    const scenario = { preset: 'survey', years: 10, mortalityPercent: 4 }
    const simulated = crownStand(SITE, crowns, scenario)
    const later = treesWith(flights[1], (tree, i) => {
      tree.state = simulated[i].drawing === 'snag' ? 'dead' : 'live'
      tree.stateFrom = 'rule'
    })
    const dead = simulated.filter((tree) => tree.drawing === 'snag').length
    expect(dead).toBeGreaterThan(20)
    expect(dead).toBeLessThan(380)
    const scene = buildLiveScene({
      origin: { lng: SITE[0], lat: SITE[1] },
      shape: { near: { spacing: 4, half: 200 } },
      groundAt: () => DATUM,
      trees: drawnTrees(later, () => ({ species: 'pine' })),
      treeSource: 'measured',
      camera: { position: [0, 0, DATUM + 2], bearingDegrees: 0, pitchDegrees: 0, verticalFovDegrees: 40 },
    })
    expect([scene.trees.count, scene.treated!.count]).toEqual([400 - dead, dead])
    expect(flights[1].at(0).state).toBeNull()
  })
})
