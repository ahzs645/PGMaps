import { readFileSync } from 'node:fs'
import intersects from '@turf/boolean-intersects'
import { describe, expect, it } from 'vitest'
import { pathLines, type CampusPaths } from './campusPaths'
import { deckTraces } from './deckTrace'
import { createWalking, type TrailPacket } from './walking'
import { searchCampus, type CampusMapData } from './campusJourney'
import { readRoute } from './routeLink'

const load = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const packet: TrailPacket = load('./trails.json')
const patch: CampusPaths = load('./campus-paths.json')
const network = createWalking(packet, patch)
const { walks, choices, originalChoices, anchor, walkBetween } = network
const campus = { network, directory: { search: () => [] } } as unknown as CampusMapData
describe('UNBC revised paths', () => {
  it('preserves the original upload, pins the patch and retains a decision for every suggestion', () => {
    expect(packet).toEqual(load('./trails.json'))
    expect(() => createWalking({ ...packet, sourceSha256: 'other' }, patch)).toThrow(/realigned/)
    expect(originalChoices).toHaveLength(20)
    expect(choices).toHaveLength(114)
    expect(walks.review).toHaveLength(35)
    expect(walks.review.every((d) => d.nearby && d.outcome)).toBe(true)
    expect(walks.review.filter((d) => d.outcome === 'Accepted for planning')).toHaveLength(25)
    const contacts = Object.values(walks.nodes).flatMap((n) => n.assumptionIds ?? [])
    expect([...contacts, ...walks.edges.flatMap((e) => e.assumptionId ?? [])].sort()).toEqual(
      walks.review
        .filter((d) => d.outcome === 'Accepted for planning')
        .map((d) => d.id)
        .sort(),
    )
    expect(new Set(walks.edges.map((e) => e.id)).size).toBe(walks.edges.length)
    expect(walks.edges.every((e) => e.lengthMetres > 0 && walks.nodes[e.from] && walks.nodes[e.to])).toBe(true)
    expect(new Set(walks.edges.flatMap((e) => e.sourceRoute ?? []))).toEqual(
      new Set([...network.pathIds, ...patch.additions.map((p) => p.id)]),
    )
    for (const n of ['n0304', 'n0313', 'n0079', 'n0009', 'n0245', 'n0246'])
      expect(walks.nodes[n]).toEqual(packet.nodes[n])
  })
  // Slow, as it walks every pair of paths: the work grows with the square of their number.
  it('connects every pair in both directions on the connected campus and keeps the lab separate', () => {
    for (const a of choices)
      for (const b of choices)
        if (a < b) {
          const forward = walkBetween(anchor(a), anchor(b))
          const reverse = walkBetween(anchor(b), anchor(a))
          if (a === 'L16' || b === 'L16') {
            expect(forward).toBeNull()
            expect(reverse).toBeNull()
          } else {
            expect(forward!.metres).toBeGreaterThan(0)
            expect(forward!.metres).toBeCloseTo(reverse!.metres, 6)
            expect(forward!.coordinates.at(-1)).toEqual(anchor(b).coordinate)
          }
        }
    expect(walks.edges.some((e) => e.assumptionId === 'M01')).toBe(false)
    expect(readRoute(campus, '?from=P01&to=e0343@0.2')).toBeUndefined()
  }, 30_000)
  it('joins Ring Road to both arcs, the basement apron and the west approach without an indoor leg', () => {
    const road = network.onEdge('e4001', network.point('n0063'))
    for (const id of ['W26', 'W28', 'W29', 'W31', 'W32']) {
      const route = walkBetween(road, anchor(id))!
      expect(route.warnings.join(' ')).toMatch(/vehicles/)
      expect(route.steps.map((s) => s.id)).toContain(id === 'W26' ? 'W33' : 'W30')
    }
    // Either side of the island can be walked without cutting across the centre.
    const west = network.onEdge('e4199', network.point('n3800'))
    expect(walkBetween(west, anchor('W31'))!.steps.map((s) => s.id)).toEqual(['W31'])
    expect(walkBetween(west, anchor('W30'))!.steps.map((s) => s.id)).toEqual(['W29', 'W30'])
  })
  it('takes the nearer Agora stairs in either direction and flags the change of level', () => {
    for (const [door, stairs] of [
      ['W34', 'W37'],
      ['W35', 'W36'],
    ]) {
      for (const [start, end] of [
        [door, 'L18'],
        ['L18', door],
      ]) {
        const trip = walkBetween(anchor(start), anchor(end))!
        expect(trip.steps.map((s) => s.id).filter((id) => id === 'W36' || id === 'W37')).toEqual([stairs])
        expect(trip.warnings.join(' ')).toMatch(/outdoor stairs/)
      }
    }
    expect(walkBetween(anchor('W34'), anchor('W35'))!.warnings).toEqual([])
  })
  it('uses the marked crossings and the short paths seen from the street', () => {
    const between = (a: string, b: string) => {
      const [from, to] = [a, b].map((id) => ({ id, node: id, name: id, coordinate: network.point(id) }))
      const forward = walkBetween(from, to)!
      expect(walkBetween(to, from)!.metres).toBeCloseTo(forward.metres, 6)
      return { ids: forward.steps.map((s) => s.id), metres: forward.metres }
    }
    // From the parking lots to the doors.
    expect(between('n5102', 'n2802').ids).toEqual(['W41', 'W40', 'L04', 'W18'])
    expect(between('n5202', 'n2802').ids).toContain('W40')
    expect(between('n0290', 'n2802').ids).toContain('W39')
    expect(between('n5301', 'n2205').ids).toEqual(['W43', 'W12'])
    // From the north-west of the bus loop to the south doors of Building 06. It was twice as far round the east side.
    const doors = between('n0223', 'n0002')
    expect(doors.ids).toEqual(['W46', 'L01'])
    expect(doors.metres).toBeLessThan(38)
    // South of Building 03: up the walk to the door, or round by the lower path without the steps.
    expect(between('n0034', 'n0037').metres).toBeLessThan(46)
    expect(between('n0034', 'n0267').ids).toEqual(['L03', 'W47', 'L03', 'L13'])
    // Each arm of Ceremonial Road and Ring Road at its own crosswalk.
    expect(between('n0216', 'n0240')).toMatchObject({ ids: ['L10', 'W44', 'L10'] })
    expect(between('n0216', 'n0240').metres).toBeLessThan(35)
    expect(between('n0216', 'n0133').metres).toBeLessThan(50)
    expect(between('n0159', 'n5503').ids).toEqual(['L08', 'W45'])
  })
  it('walks to the botanical garden, its labyrinth and the community garden from the ring road', () => {
    const labyrinth = walkBetween(anchor('W18'), anchor('W52'))!
    expect(labyrinth.steps.slice(-3).map((s) => s.id)).toEqual(['W02', 'W48', 'W52'])
    expect(labyrinth.metres).toBeGreaterThan(400)
    expect(labyrinth.metres).toBeLessThan(800)
    expect(
      walkBetween(anchor('W18'), anchor('W55'))!
        .steps.slice(-3)
        .map((s) => s.id),
    ).toEqual(['W49', 'W54', 'W55'])
  })
  it('walks through the older garden over either bridge to the Rotary Pavilion', () => {
    const at = (id: string) => ({ id, node: id, name: id, coordinate: network.point(id) })
    const edges = (a: string, b: string) => {
      const line = walkBetween(at(a), at(b))!.coordinates
      return walks.edges.flatMap(({ id, from, to }) =>
        line.some((p, i) => i && [line[i - 1], p].every((q) => q === network.point(from) || q === network.point(to)))
          ? [id]
          : [],
      )
    }
    // The long bridge from bank to bank, and the short one by the waterfall pond.
    expect(edges('n8105', 'n8223')).toContain('e8227')
    expect(edges('n8357', 'n8348')).toContain('e8355')
    // From the ring road's sidewalk through the arbour.
    const pavilion = walkBetween(at('n0291'), at('n8368'))!
    expect(pavilion.steps.map(({ id }) => id)).toEqual(expect.arrayContaining(['W76', 'W75', 'W80']))
    expect(pavilion.metres).toBeLessThan(330)
    // Lot A's kerb is joined to the garden and, past the steps, to Lot B's.
    const lots = walkBetween(at('n8316'), at('n2003'))!
    expect(lots.steps.map(({ id }) => id)).toEqual(['W75', 'W71'])
    expect(lots.warnings).toEqual([])
  })
  it('says where a walk has outdoor steps, and only where it takes them', () => {
    const at = (id: string) => ({ id, node: id, name: id, coordinate: network.point(id) })
    const said = (a: string, b: string) => walkBetween(at(a), at(b))!.warnings
    const east = "This route uses outdoor stairs at the library's east door. Check for ice and closures."
    expect(said('n0052', 'n3102')).toEqual([east])
    expect(said('n3102', 'n0052')).toEqual([east])
    expect(said('n0052', 'n3101')).toEqual([])
    expect(said('n0264', 'n2402')).toEqual([
      'This route uses outdoor stairs by the Maintenance Building. Check for ice and closures.',
    ])
    expect(said('n2402', 'n3102')).toEqual([
      "This route uses outdoor stairs by the Maintenance Building and at the library's east door. Check for ice and closures.",
    ])
    expect(walkBetween(anchor('W34'), anchor('L18'))!.warnings).toEqual([
      'This route uses outdoor stairs at the Agora. Check for ice and closures.',
    ])
    expect(said('n2003', 'n8210')).toEqual(['This route uses outdoor stairs by the pond. Check for ice and closures.'])
    expect(said('n0037', 'n0039')).toEqual([
      'This route uses outdoor stairs south of McCaffray Hall. Check for ice and closures.',
    ])
    expect(said('n0034', 'n0039')).toEqual([])
    // The flights are straight. The path between them keeps its curve.
    for (const id of ['e3102', 'e2402', 'e0035', 'e8104']) expect(network.curves.has(id)).toBe(false)
  })
  it('goes to the Christmas tree farm by the trail', () => {
    const stop = (id: string) => ({ id, node: id, name: id, coordinate: network.point(id) })
    const walk = walkBetween(stop('n0077'), stop('n8735'))!
    expect([...new Set(walk.steps.map(({ id }) => id))]).toEqual(['W81', 'W82'])
    expect(walk.metres).toBeGreaterThan(700)
    expect(walk.metres).toBeLessThan(760)
  })
  it('consolidates strokes while preserving all tap targets, junctions, stops and parallel walks', () => {
    const lines = pathLines(network)
    expect(lines.length).toBeLessThan(walks.edges.length / 2)
    // The display samples add no nodes or selectable edges to the router.
    expect(walks.edges).toHaveLength(924)
    expect(lines.reduce((n, line) => n + line.coordinates.length - 1, 0)).toBeLessThan(walks.edges.length * 5)
    const tips = new Set(lines.flatMap(({ coordinates }) => [coordinates[0], coordinates.at(-1)]))
    for (const id of choices) expect(tips.has(anchor(id).coordinate), id).toBe(true)
    for (const edge of walks.edges) {
      const [x, y] = network.point(edge.from),
        [u, v] = network.point(edge.to)
      const middle = network.onEdge(edge.id, [(x + u) / 2, (y + v) / 2])
      expect(middle.split?.edge).toBe(edge)
      expect(network.component(middle)).toBe(network.component({ ...middle, split: undefined, node: edge.from }))
      if (walks.nodes[edge.from].assumptionIds?.length) expect(tips.has(network.point(edge.from))).toBe(true)
    }
    const ring = walkBetween(anchor('W12'), anchor('W16'))!
    expect(ring.steps.some((s) => s.id === 'W23')).toBe(true)
    expect(ring.metres).toBeLessThan(45)
  })
  it.each([
    ['n0103', ['e0093', 'e0096', 'e0097', 'e0294', 'e0297']],
    ['n0112', ['e0105', 'e0106', 'e0321']],
  ] as const)('routes every turn at %s through a single point with no backtracking', (node, ids) => {
    const incident = walks.edges.filter((e) => e.from === node || e.to === node)
    expect(incident.map((e) => e.id).sort()).toEqual(ids)
    const joint = network.point(node)
    const lines = pathLines(network)
    expect(lines.filter((l) => l.coordinates[0] === joint || l.coordinates.at(-1) === joint)).toHaveLength(ids.length)
    for (const a of incident)
      for (const b of incident) {
        if (a === b) continue
        const from = network.onEdge(a.id, network.point(a.from === node ? a.to : a.from))
        const to = network.onEdge(b.id, network.point(b.from === node ? b.to : b.from))
        const route = walkBetween(from, to)!
        expect(route.coordinates).toEqual([from.coordinate, joint, to.coordinate])
        expect(route.drawn.filter((p) => p === joint)).toHaveLength(1)
        expect(route.metres).toBeCloseTo(a.lengthMetres + b.lengthMetres)
      }
  })
  it('resolves saved taps on the trimmed ends and tiny connectors to their surviving points', () => {
    const old = {
      n0096: ['n0097', 'n0102', 'e0092', 'e0328'],
      n0103: ['n0098', 'n0309', 'n0310', 'e0295', 'e0296', 'e0327'],
      n0112: ['n0336', 'e0322'],
      n0039: ['n0266', 'e0255'],
    }
    for (const [node, ids] of Object.entries(old))
      for (const id of ids) {
        expect(walks.nodes[id]).toBeUndefined()
        expect(walks.edges.some((e) => e.id === id)).toBe(false)
        const saved = id.startsWith('e') ? id + '@0.6' : id
        expect(readRoute(campus, '?from=L07&to=' + saved)?.to).toMatchObject({
          id: node,
          node,
          coordinate: network.point(node),
        })
      }
    expect(readRoute(campus, '?from=L07&to=e0322@1.2')).toBeUndefined()
  })
  it('keeps the rounded line within 60 cm of each measured edge and passes through every endpoint', () => {
    const { x_m_per_degree: mx, y_m_per_degree: my } = walks.projection
    expect(network.curves.has(network.busLoopEntry.split!.edge.id)).toBe(false)
    const paving = deckTraces(walks)
    expect(paving.size).toBe(10)
    for (const { id, from, to } of walks.edges) {
      const line = network.curves.get(id)
      // The deck's lines follow the paving instead, up to 8 m from the trace. `campusJourney.test.ts` holds them.
      if (!line || paving.has(id)) continue
      expect(line[0]).toBe(network.point(from))
      expect(line.at(-1)).toBe(network.point(to))
      let previous = 0
      for (const p of line.slice(1, -1)) {
        const { coordinate: q, split } = network.onEdge(id, p)
        expect(split!.t).toBeGreaterThan(previous)
        previous = split!.t
        expect(Math.hypot((p[0] - q[0]) * mx, (p[1] - q[1]) * my)).toBeLessThanOrEqual(0.600001)
      }
    }
  })
  it('follows both sides of the Building 06 bend in either direction without moving the fork or a saved tap', () => {
    const { curves, point, onEdge } = network
    const bend = curves.get('e0102')!
    const original = [...bend]
    expect(bend.length).toBeGreaterThan(3)
    // The link up to Building 20 forks at both ends since the walk to its front doors, so it has no bend to follow.
    expect(curves.has('e0341')).toBe(false)
    const a = anchor('L07')
    const b = onEdge('e0103', point('n0110'))
    const forward = walkBetween(a, b)!
    expect(forward.coordinates).toEqual([a.coordinate, point('n0109'), b.coordinate])
    expect(forward.drawn).toEqual([...bend, ...curves.get('e0103')!.slice(1)])
    expect(walkBetween(b, a)!.drawn).toEqual([...forward.drawn].reverse())
    expect(bend).toEqual(original)
    const cut = onEdge('e0102', bend[2])
    expect(cut.marker).toEqual(walkBetween(a, cut)!.drawn.at(-1))
    expect(cut.marker).toEqual(walkBetween(cut, a)!.drawn[0])
    expect(walkBetween(a, cut)!.drawn.at(-1)![0]).toBeCloseTo(bend[2][0], 10)
    const saved = readRoute(campus, '?from=L07&to=' + cut.id)!
    expect(saved.to).toMatchObject({ split: { edge: { id: 'e0102' }, t: expect.closeTo(cut.split!.t, 9) } })
    expect(walkBetween(a, cut)!.metres).toBeCloseTo(cut.split!.edge.lengthMetres * cut.split!.t)
    expect(pathLines(network, new Map([['e0102', true]])).some((l) => l.coordinates.includes(bend[1]))).toBe(false)
  })
  it('preserves all road intersections without drawing extra crossings on the bends', () => {
    const roads = load('./unbc-roads.geojson') as GeoJSON.FeatureCollection<GeoJSON.LineString>
    const streets: GeoJSON.MultiLineString = {
      type: 'MultiLineString',
      coordinates: roads.features.map((f) => f.geometry.coordinates),
    }
    const crossings = walks.edges.filter((e) =>
      intersects(streets, { type: 'LineString', coordinates: [network.point(e.from), network.point(e.to)] }),
    )
    expect(crossings).toHaveLength(38)
    for (const e of crossings) expect(network.curves.has(e.id)).toBe(false)
    expect(intersects(streets, { type: 'MultiLineString', coordinates: [...network.curves.values()] })).toBe(false)
  })
  it('keeps fork arms from crossing again after their common endpoint', () => {
    for (const node of Object.keys(walks.nodes)) {
      const arms = walks.edges
        .filter((e) => e.from === node || e.to === node)
        .map((e) => {
          const line = network.curves.get(e.id) ?? [network.point(e.from), network.point(e.to)]
          return e.from === node ? line : [...line].reverse()
        })
      if (arms.length < 3) continue
      for (const [i, [start, ...rest]] of arms.entries()) {
        // Leave out just the common endpoint, including on straight segments.
        const tip = start.map((v, k) => v + (rest[0][k] - v) * 0.001)
        for (const other of arms.slice(i + 1)) {
          const cross = intersects(
            { type: 'LineString', coordinates: [tip, ...rest] },
            { type: 'LineString', coordinates: other },
          )
          expect(cross, node).toBe(false)
        }
      }
    }
  })
  it('allows new paths in search and route links, including stops picked along an edge', () => {
    for (const { id, name } of patch.additions) {
      expect(searchCampus(campus, name)).toContainEqual(anchor(id))
      const edge = walks.edges.find((e) => e.sourceRoute === id)!
      const result = readRoute(campus, '?from=' + id + '&to=' + edge.id + '@0.4')
      expect(result?.from).toEqual(anchor(id))
      expect(result?.to).toMatchObject({ split: { edge } })
    }
  })
  it('keeps the four maintenance bands and vehicle references out of the router', () => {
    const snow = load('./unbc-winter.geojson') as GeoJSON.FeatureCollection
    const overlaps = load('./unbc-road-overlaps.geojson') as GeoJSON.FeatureCollection
    expect(overlaps.features).toHaveLength(32)
    expect(overlaps.features.filter((x) => x.properties!.angle_deg >= 45)).toHaveLength(28)
    // Join the Library walk to L04 on the west side of Ring Road.
    expect(overlaps.features.some((x) => x.properties!.trail === 'W11')).toBe(false)
    expect(walkBetween(anchor('W11'), anchor('P01'))!.steps[0].id).toBe('W11')
    const roads = load('./unbc-roads.geojson') as GeoJSON.FeatureCollection
    expect(snow.features.map((f) => f.properties!.priority)).toEqual([1, 2, 3, 4])
    expect(new Set(roads.features.map((f) => f.properties!.category))).toEqual(
      new Set(['road', 'loop', 'track', 'service', 'parking']),
    )
    expect(
      roads.features.filter((f) => f.properties!.category === 'loop').every((f) => f.properties!.oneway === 'yes'),
    ).toBe(true)
    for (const record of [...roads.features, ...snow.features]) expect(choices).not.toContain(record.properties!.id)
  })
})
