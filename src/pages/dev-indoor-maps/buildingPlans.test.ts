import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { openingFaces, readDrawing } from './interiorDrawing'

const data = gunzipSync(readFileSync(new URL('./building-plans.bin', import.meta.url))).toString()
const packet = readDrawing(JSON.parse(data))
const floors = packet.buildings.flatMap((b) => b.floors)

describe('Separate building plans', () => {
  it('keeps the three Floor 5 drawings separate from visitor floors and directions', () => {
    const text = gunzipSync(readFileSync(new URL('./fifth-plans.bin', import.meta.url))).toString()
    const fifth = readDrawing(JSON.parse(text)).buildings.flatMap((b) => b.floors)
    expect(fifth.map((f) => [f.id, f.rooms.length])).toEqual([
      ['04-5', 4],
      ['08-5', 3],
      ['10-5', 4],
    ])
    for (const f of fifth) {
      expect(f.connections).toBeUndefined()
      expect(f.traces).toHaveLength(0)
      expect(f.walls.length).toBeGreaterThan(0)
      expect(f.treads.length).toBeGreaterThan(0)
      for (const plan of [true, false]) expect(openingFaces(f, plan, false).length).toBeGreaterThan(0)
    }
    expect(text).not.toMatch(/sourceHandle|arcHandle|hingeMetres|\.dwg|geometry\.json|\/Users\//i)
  })

  it('retains all six drawings and their tags without source metadata or route links', () => {
    expect(floors.map((f) => [f.id, f.rooms.length])).toEqual([
      ['02-0', 19],
      ['02-1', 30],
      ['12-1', 4],
      ['12-2', 5],
      ['19-0', 6],
      ['19-1', 18],
    ])
    expect(new Set(floors.flatMap((f) => f.rooms.map((r) => r.number))).size).toBe(82)
    expect(floors.every((f) => !f.connections && !f.traces.length && f.walls.length && f.stairs.length)).toBe(true)
    expect(data).not.toMatch(/sourceHandle|arcHandle|hingeMetres|\.dwg|geometry\.json|\/Users\//i)
    expect(floors.reduce((n, f) => n + f.treads.length / 6, 0)).toBe(159)
  })

  it('renders only interpreted spans and can omit the interior subset in both views', () => {
    expect(floors.map((f) => f.openings?.length)).toEqual([16, 24, 4, 3, 3, 22])
    const maintenance = floors[2]
    expect(maintenance.openings).toContainEqual({ span: [3.07, 5.74, 3.99, 5.74], betweenRooms: false })
    for (const plan of [true, false]) {
      expect(openingFaces(maintenance, plan, true)).toHaveLength(18)
      expect(openingFaces(maintenance, plan, false)).toHaveLength(54)
    }
    expect(maintenance.rooms.find((r) => r.number === '12-101')?.boundary).toBe('single')
    const invalid = JSON.parse(data)
    invalid.buildings[0].floors[0].openings[0].span = [1, 1, 1, 1]
    expect(() => readDrawing(invalid)).toThrow()
  })
})
