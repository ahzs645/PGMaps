import { describe, expect, it, vi } from 'vitest'
import { raiseCreekNames } from './creekNames'

function mapOf(order: string[]) {
  return {
    getLayersOrder: () => order,
    getLayer: (id: string) => (order.includes(id) ? { id } : undefined) as never,
    moveLayer: vi.fn((id: string, before: string) => {
      order.splice(order.indexOf(id), 1)
      order.splice(order.indexOf(before), 0, id)
      return undefined as never
    }),
  }
}

describe('raiseCreekNames', () => {
  it('leaves no label between the flat layers of the light basemap, and moves nothing twice', () => {
    const order = ['background', 'waterway_label', 'tunnel_service_case', 'boundary', 'watername_ocean', 'place_town']
    const map = mapOf(order)
    raiseCreekNames(map)
    raiseCreekNames(map)
    expect(order).toEqual([
      'background',
      'tunnel_service_case',
      'boundary',
      'waterway_label',
      'watername_ocean',
      'place_town',
    ])
    expect(map.moveLayer).toHaveBeenCalledOnce()
  })

  it('leaves the dark basemap, and one without these layers, alone', () => {
    for (const order of [['roads', 'waterway_label', 'watername_ocean'], ['roads', 'waterway_label'], ['roads']]) {
      const map = mapOf(order)
      raiseCreekNames(map)
      expect(map.moveLayer).not.toHaveBeenCalled()
    }
  })
})
