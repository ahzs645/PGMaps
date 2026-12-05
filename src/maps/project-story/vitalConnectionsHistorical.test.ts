import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizeProjectPackage } from '@/lib/projectPackages'

const json = (path: string) => JSON.parse(readFileSync(`public/data/projects/${path}`, 'utf8'))
const pack = (name: string) => {
  const value = normalizeProjectPackage(json(`vital-connections-${name}.json`))
  if (!value || value.workspace?.type !== 'story-map') throw Error('Expected a story map')
  for (const scene of value.scenes) {
    for (const id of scene.visibleLayerIds ?? [])
      expect(value.workspace.layers.some((layer) => layer.id === id)).toBe(true)
  }
  return value.workspace
}
describe('Vital Connections historical additions', () => {
  it('keeps reports distinct and never converts uncertain or restricted events to closed reaches', () => {
    const workspace = pack('closures-2021')
    const ids = new Set<string>()
    const count: Record<string, number> = {}
    for (const layer of workspace.layers) {
      expect(layer.geometry).toBe('point')
      expect(layer.fillOpacity).toBeGreaterThan(0)
      const collection = json(layer.data!.split('/').pop()!)
      count[layer.id] = collection.features.length
      for (const item of collection.features) {
        const p = item.properties
        expect(ids.has(p.id)).toBe(false)
        ids.add(p.id)
        expect(item.geometry.type).toBe('Point')
        expect(p.geometry_role).toMatch(/not a closure extent/)
        expect(p.status.toLowerCase()).toBe(layer.id)
        expect(p.snapshot_local_time).toBe('2021-11-18T15:00:00-08:00')
        expect(Date.parse(p.record_local_time)).toBeLessThanOrEqual(Date.parse(p.snapshot_local_time))
        if (p.id === 'DBC-35100') expect(layer.id).toBe('conflicting')
        if (p.id === 'DBC-35112') expect(layer.id).toBe('uncertain')
      }
    }
    expect(count).toEqual({ closed: 6, restricted: 2, conflicting: 1, uncertain: 1 })
  })

  it('uses all 11 named transportation districts and only the five displayed recovery classes', () => {
    const workspace = pack('road-recovery')
    const layer = workspace.layers[0]
    const collection = json(layer.data!.split('/').pop()!)
    const names = new Set<string>()
    const count: Record<number, number> = {}
    for (const item of collection.features) {
      const p = item.properties
      expect(item.geometry.type).toMatch(/^(Multi)?Polygon$/)
      expect(names.has(p.label)).toBe(false)
      expect(layer.category?.colors[p.report_class]).toMatch(/^#[0-9a-f]{6}$/)
      expect(p).not.toHaveProperty('hazard_ratio')
      names.add(p.label)
      count[p.report_swatch_rank] = (count[p.report_swatch_rank] ?? 0) + 1
      if (p.label === 'Cariboo') expect(p.report_swatch_rank).toBe(1)
      if (p.label === 'Fort George') expect(p.report_swatch_rank).toBe(2)
    }
    expect(names.size).toBe(11)
    expect(count).toEqual({ 1: 1, 2: 2, 3: 3, 4: 1, 5: 4 })
  })
})
