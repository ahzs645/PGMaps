import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildTerrainDisplay } from '@pgmaps/geo-toolkit/grids'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { CIVIC_BOUNDS, loadCivic, loadRoofs, ROOF_BOUNDS } from './data'
import { siteModel } from './siteModel'
import { presetProfile } from './street/profile'
import { boundsPolygon, createStudy } from './study'
import type { LngLat, SiteBuilding, UrbanScenario } from './types'
import { readScenario } from './validation'

type Piece = { name: string; faces: number[][][]; lines: number[][][] }

/** Read the OBJ as an external client would, enforcing one-based indices across object boundaries. */
function parse(obj: string) {
  const vertices: number[][] = []
  const parts: Piece[] = []
  for (const row of obj.trim().split('\n')) {
    const [kind, ...args] = row.split(' ')
    if (kind === '#') continue
    if (kind === 'o' && args.length === 1) parts.push({ name: args[0], faces: [], lines: [] })
    else if (kind === 'v' && args.length === 3 && args.map(Number).every(Number.isFinite))
      vertices.push(args.map(Number))
    else if ((kind === 'f' && args.length === 3) || (kind === 'l' && args.length > 3)) {
      const points = args.map((i) => vertices[Number(i) - 1])
      if (points.some((point) => !point)) throw Error('Invalid OBJ index')
      if (kind === 'l' && points[0] !== points.at(-1)) throw Error('Unclosed outline')
      parts[parts.length - 1][kind === 'l' ? 'lines' : 'faces'].push(points)
    } else throw Error('Unexpected OBJ row ' + row)
  }
  return parts
}

const signedArea = ([a, b, c]: number[][]) => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2

/** Signed volumes of tetrahedra from the origin are positive in sum for an outward-facing solid. */
function signedVolume({ faces }: Piece) {
  let sum = 0
  for (const [a, b, c] of faces) {
    sum += a[0] * (b[1] * c[2] - b[2] * c[1])
    sum += a[1] * (b[2] * c[0] - b[0] * c[2])
    sum += a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  return sum / 6
}

/** Every edge of a closed solid appears exactly twice with opposing directions, including courtyard walls. */
function roofArea({ faces }: Piece) {
  const edges = new Set<string>()
  let area = 0
  for (const face of faces) {
    for (let i = 0; i < 3; i++) {
      const edge = `${face[i]}|${face[(i + 1) % 3]}`
      if (edges.has(edge)) throw Error('Repeated oriented edge ' + edge)
      edges.add(edge)
    }
    if (face.every((p) => p[2] === 0)) expect(signedArea(face)).toBeLessThan(0)
    else if (face.every((p) => p[2] > 0)) {
      expect(signedArea(face)).toBeGreaterThan(0)
      area += signedArea(face)
    } else expect(signedArea(face)).toBeCloseTo(0)
  }
  for (const edge of edges) if (!edges.has(edge.split('|').reverse().join('|'))) throw Error('Open edge ' + edge)
  return area
}

const centre: LngLat = [-122, 54]
const site = siteRectangle(centre, 100, 80)
const building: SiteBuilding = {
  id: 'hall',
  name: 'Town hall',
  geometry: siteRectangle(offsetPoint(centre, 45, 0), 20, 10),
  heightM: 13.5,
  groundM: 692,
  floors: 4,
  use: null,
  source: 'Inventory',
}
const scenario: UrbanScenario = {
  site,
  baseline: [building],
  proposed: [{ ...building, heightM: null }],
  floorHeightM: 3.2,
  corridor: [centre, offsetPoint(centre, 28, 0)],
}
const street = presetProfile()

afterEach(() => vi.unstubAllGlobals())

describe('site model OBJ', () => {
  it('matches the terrain origin and horizontal scale, preserving the whole intersecting building on flat ground', () => {
    const study = createStudy(scenario)
    const text = siteModel(study, scenario, street, true)
    const [boundary, hall, ...rest] = parse(text)
    const { grid } = buildTerrainDisplay({ elevationAt: () => 0 }, study.bounds, 32, { encodeImage: () => '' })
    expect(text).toContain(`WGS84 origin (longitude, latitude): ${study.bounds[0]}, ${study.bounds[1]}`)
    expect(text).toContain('Explicit height 13.5 m')
    expect(rest).toHaveLength(0)
    expect(boundary.lines[0][0]).toEqual([0, 0, 0])
    expect(boundary.lines[0][2][0]).toBeCloseTo(grid.width * grid.dx, 6)
    expect(boundary.lines[0][2][1]).toBeCloseTo(grid.height * grid.dy, 6)
    expect(study.baseline[0].footprintM2).toBeCloseTo(150)
    expect(roofArea(hall)).toBeCloseTo(200)
    expect(new Set(hall.faces.flat().map((p) => p[2]))).toEqual(new Set([0, 13.5]))
  })

  it('uses estimated height and the actual proposal bands with upward-facing ground surfaces', () => {
    const text = siteModel(createStudy(scenario), scenario, street, false)
    const [, hall, ...bands] = parse(text)
    expect(text).toContain('Estimated height 12.8 m from 4 floors at 3.2 m')
    expect(Math.max(...hall.faces.flat().map((p) => p[2]))).toBeCloseTo(12.8)
    expect(bands).toHaveLength(street.bands.length)
    bands.forEach(({ faces }, i) => {
      expect(faces.flat().every((p) => p[2] === 0)).toBe(true)
      expect(faces.every((face) => signedArea(face) > 0)).toBe(true)
      expect(faces.reduce((area, face) => area + signedArea(face), 0)).toBeCloseTo(street.bands[i].width * 28)
    })
  })

  it('caps disjoint parts separately with open courtyards even when all rings are clockwise', () => {
    const outer = siteRectangle(centre, 30, 20).coordinates[0].reverse()
    const court = siteRectangle(centre, 10, 4).coordinates[0].reverse()
    const wing = siteRectangle(offsetPoint(centre, -33, 0), 10, 8).coordinates[0].reverse()
    const geometry: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: [[outer, court], [wing]] }
    const input = readScenario({ ...scenario, corridor: null, proposed: [{ ...building, geometry }] })
    const [, main, annex] = parse(siteModel(createStudy(input), input, street, false))
    expect(roofArea(main)).toBeCloseTo(560)
    expect(roofArea(annex)).toBeCloseTo(80)
    const walls = main.faces.filter((face) => face.some((p) => p[2] > 0) && face.some((p) => p[2] === 0))
    expect(walls).toHaveLength(16)
  })

  it.each([
    { count: 2, stagger: 0 },
    { count: 24, stagger: 0 },
    { count: 2, stagger: 0.002 },
  ])('keeps the exact boundary of $count courtyards staggered by $stagger m', ({ count, stagger }) => {
    const rectangle = (x: number, y: number, w: number, h: number) => [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
      [x, y],
    ]
    const outer = rectangle(10, 10, 80, 60)
    if (count > 2) outer.splice(1, 0, [50, 10])
    const holes = Array.from({ length: count }, (_, i) => {
      const ring = rectangle(15 + 11 * (i % 6), 15 + 11 * Math.floor(i / 6) + i * stagger, 8, 8)
      return i % 2 ? ring.reverse() : ring
    })
    const rings = [outer.reverse(), ...holes]
    const coordinates = rings.map((ring) => ring.map(([x, y]) => offsetPoint(centre, x - 50, y - 40)))
    const record = { ...building, geometry: { type: 'Polygon', coordinates } }
    const input = readScenario({ ...scenario, baseline: [record], proposed: [record], corridor: null })
    const [, solid] = parse(siteModel(createStudy(input), input, street, false))

    // An unbroken triangle edge across two holes can duplicate an internal
    // wall even when roof area and oriented edge counts appear correct.
    const edge = (a: number[], b: number[]) =>
      [a, b]
        .map(([x, y]) => x.toFixed(5) + ',' + y.toFixed(5))
        .sort()
        .join('|')
    const expected = rings.flatMap((ring) => ring.slice(1).map((p, i) => edge(ring[i], p)))
    const actual = solid.faces.flatMap((face) => {
      const base = face.filter((p) => p[2] === 0)
      return base.length === 2 ? [edge(base[0], base[1])] : []
    })
    expect(actual.sort()).toEqual(expected.sort())
    const area = 80 * 60 - count * 8 * 8
    expect(roofArea(solid)).toBeCloseTo(area, 4)
    expect(signedVolume(solid)).toBeCloseTo(area * building.heightM!, 3)
    const vertices = new Set(solid.faces.flat()).size
    // Euler characteristic of a closed triangular mesh with one handle per courtyard.
    expect(vertices - solid.faces.length / 2).toBe(2 - 2 * count)
  })

  it('omits deleted and out-of-site records and draws unknown heights and boundary holes as lines', () => {
    const empty = { ...building, id: 'empty', name: 'Shed', floors: null, heightM: null }
    const distant = { ...building, id: 'far', geometry: siteRectangle(offsetPoint(centre, 140, 0), 10, 10) }
    const input = readScenario({
      ...scenario,
      site: { ...site, coordinates: [...site.coordinates, ...siteRectangle(centre, 10, 10).coordinates] },
      proposed: [empty, distant],
      corridor: null,
    })
    const text = siteModel(createStudy(input), input, street, false)
    expect(text).toContain('Height unknown')
    expect(text).not.toContain('Town hall')
    const pieces = parse(text)
    expect(pieces.map((p) => p.lines.length)).toEqual([2, 1])
    expect(pieces.flatMap((p) => p.faces)).toHaveLength(0)
  })

  it('exports the bundled roof and civic examples with their source credits and distinct height coverage', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const path = url.includes('buildings.generated.city.jsonl')
        ? new URL('../dev-lidar/buildings.generated.city.jsonl', import.meta.url)
        : new URL(`../../../public${url}`, import.meta.url)
      return new Response(await readFile(path))
    })
    const roofs = await loadRoofs()
    const campus = readScenario({ ...scenario, site: boundsPolygon(ROOF_BOUNDS), baseline: roofs, proposed: roofs })
    const model = siteModel(createStudy(campus), campus, street, true)
    expect(model).toContain('Province of British Columbia')
    const solids = parse(model).slice(1)
    expect(solids).toHaveLength(64)
    expect(solids.every((piece) => roofArea(piece) > 0)).toBe(true)
    const city = await loadCivic()
    const downtown = readScenario({ ...scenario, site: boundsPolygon(CIVIC_BOUNDS), baseline: city, proposed: city })
    const civic = siteModel(createStudy(downtown), downtown, street, true)
    expect(civic).toContain('City of Prince George · Open Data')
    expect(
      parse(civic)
        .slice(1)
        .every((p) => p.lines.length > 0 && !p.faces.length),
    ).toBe(true)
  })
})
