import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { forestryStop, searchCampus, type CampusMapData } from './campusJourney'
import { createWalking } from './walking'
import { readRoute, routeParams } from './routeLink'
import { readDrawing, type DrawingPacket } from './interiorDrawing'

describe('Reviter drawing preview', () => {
  const packet: DrawingPacket = {
    format: 'reviter-drawing-preview',
    version: 1,
    routingEligible: false,
    buildings: [
      {
        code: 'X',
        floors: [
          {
            id: 'f1',
            name: 'Ground',
            strokes: [0, 0, 0, 1, 0, 1],
            walls: [],
            doors: [],
            stairs: [],
            treads: [],
            regions: [],
            traces: [],
            rooms: [{ number: 'X1', name: 'Office', boundary: 'point', at: [1, 1] }],
          },
        ],
      },
    ],
  }
  it('allows point labels but rejects nonfinite meshes and routing authority', () => {
    expect(readDrawing(packet)).toBe(packet)
    const bad = structuredClone(packet)
    bad.buildings[0].floors[0].strokes[0] = NaN
    expect(() => readDrawing(bad)).toThrow()
    expect(() => readDrawing({ ...packet, routingEligible: true } as unknown as DrawingPacket)).toThrow()
  })
  it('shows only matching pairs of drawing stops and requires an assumption note', () => {
    const copy = structuredClone(packet)
    const floors = copy.buildings[0].floors
    floors.push({ ...structuredClone(floors[0]), id: 'f2' })
    floors[0].connections = [
      { kind: 'elevator', id: 'lift', at: [0, 0], title: 'Lift', to: 'f2', reason: 'Aligned shaft' },
    ]
    expect(() => readDrawing(copy)).toThrow()
    floors[1].connections = [{ ...floors[0].connections[0], to: 'f1' }]
    expect(readDrawing(copy)).toBe(copy)
    floors[1].connections[0].kind = 'stairs'
    expect(() => readDrawing(copy)).toThrow()
    floors[1].connections[0].kind = 'elevator'
    floors[1].rooms[0].boundary = 'assumed'
    expect(() => readDrawing(copy)).toThrow()
  })
  it('restores a walk only as far as the Forestry end of L16', () => {
    const network = createWalking(JSON.parse(readFileSync(new URL('./trails.json', import.meta.url), 'utf8')))
    const campus = { network, directory: { search: () => [] } } as unknown as CampusMapData
    const stop = forestryStop(network)
    expect(searchCampus(campus, 'Forestry')[0]).toEqual(stop)
    expect(searchCampus(campus, 'EFL')[0]).toEqual(stop)
    expect(network.walks.edges.some((e) => e.sourceRoute === 'L16' && e.from === stop.node)).toBe(true)
    const from = network.anchor('P01')
    const params = routeParams('', { from, to: stop, via: false, profile: 'walk', excluded: new Set() })
    expect(readRoute(campus, params.toString())?.to).toEqual(stop)
    expect(network.walkBetween(from, stop)?.steps.at(-1)?.id).toBe('L16')
  })
})
