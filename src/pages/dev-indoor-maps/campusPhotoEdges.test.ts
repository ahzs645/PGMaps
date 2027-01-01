import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync, strFromU8 } from 'fflate'
import { expect, it } from 'vitest'
import { campusPhotoEdges } from './campusPhotoEdges'

it('pins exterior landmarks to the shell that exposed them', () => {
  const read = (name: string) => gunzipSync(readFileSync(new URL('./' + name, import.meta.url)))
  const packet = JSON.parse(strFromU8(read('campusPhotoEdges.bin')))
  expect(packet.shell).toBe(createHash('sha256').update(read('campus-exterior.bin')).digest('hex'))
  const edges = campusPhotoEdges()
  expect(edges).toHaveLength(packet.edges.length)
  expect(campusPhotoEdges()).toBe(edges)
  expect(edges.every(({ a, b }) => [...a, ...b].every(Number.isFinite) && a.some((v, i) => v !== b[i]))).toBe(true)
})

it('retains exterior Revit references in shell metres and groups each opening by instance', () => {
  const edges = campusPhotoEdges()
  const instances = new Map<number, number>()
  for (const edge of edges) {
    if (edge.kind === 'window' || edge.kind === 'door') {
      instances.set(edge.id, (instances.get(edge.id) ?? 0) + 1)
    }
  }
  // The model has 30 more on the Dining Hall, above where its eaves really are.
  expect(instances.size).toBe(2770)
  expect([...instances.values()].every((count) => count === 4)).toBe(true)
  const door = edges.filter((e) => e.kind === 'door' && e.id === 293248)
  expect(door).toHaveLength(4)
  expect(door.some((e) => e.a[1] === 0 && e.b[1] === 2.21)).toBe(true)
  expect(edges.some((e) => e.kind === 'window' && e.id === 401886)).toBe(true)
  expect(edges.some((e) => e.kind === 'roofline' && e.id === 1848155)).toBe(true)
  // Projecting canopy on the parking side of 03. The three exposed edges
  // use the combined City + Revit shell and must not claim a native ID.
  const canopy = edges.filter(
    ({ kind, id, a, b }) =>
      kind === 'roofline' &&
      id < 0 &&
      a[1] === 4.4 &&
      b[1] === 4.4 &&
      Math.max(a[0], b[0]) > 72 &&
      a[2] > 119 &&
      a[2] < 132 &&
      b[2] > 119 &&
      b[2] < 132,
  )
  expect(canopy).toHaveLength(3)
  expect(edges.some((e) => e.kind === 'corner' && e.id < 0)).toBe(true)
  const guards = new Set(edges.filter((e) => e.kind === 'railing').map((e) => e.id))
  expect(guards.size).toBe(20)
  for (const id of [1856525, 2487911, 2487297, 1896481]) expect(guards.has(id)).toBe(true)
})

it('keeps the original 03 frames for comparison and only narrows the exposed stems', () => {
  const original = campusPhotoEdges('revit')
  const display = campusPhotoEdges()
  const width = (edges: typeof original, id: number) => {
    const sides = edges.filter((e) => e.id === id && e.kind === 'window')
    expect(sides).toHaveLength(4)
    const { a, b } = sides.find((e) => e.a[1] === e.b[1])!
    return Math.hypot(b[0] - a[0], b[2] - a[2])
  }
  expect(original).toHaveLength(20)
  expect(width(original, 2406552)).toBeCloseTo(1.2, 2)
  expect(width(original, 2406690)).toBeCloseTo(1.154, 2)
  for (const id of [2406552, 2406690]) {
    expect(width(display, id)).toBeCloseTo(0.64, 2)
    expect(Math.min(...display.filter((e) => e.id === id).map((e) => e.a[1]))).toBeCloseTo(4.7)
  }
  expect(width(display, 2344728)).toBeCloseTo(1.4, 2)
  expect(width(display, 2404644) + width(display, 2404648)).toBeCloseTo(1.35, 2)
  for (const id of [1161977, 1162114, 2344711, 2344713, 2485975]) {
    expect(display.filter((e) => e.id === id)).toHaveLength(4)
    expect(original.some((e) => e.id === id)).toBe(false)
  }
})
