import { magneticDeclination } from '@pgmaps/geo-toolkit/calculations/geomagnetism'
import type * as MapLibreGL from 'maplibre-gl'
import { describe, expect, it, vi } from 'vitest'

import { cameraReadout, followDeclination } from './map-status-bar'

describe('cameraReadout', () => {
  it('prints the bearing as before without a reference', () => {
    expect(cameraReadout({ zoom: 12.34, bearing: 0.2, pitch: 0 })).toBe('z 12.3')
    expect(cameraReadout({ zoom: 12, bearing: -30, pitch: 45.4 })).toBe('z 12.0  ↻ 330°  ∠ 45°')
  })

  it('labels a true bearing T, and converts a magnetic one by the declination', () => {
    expect(cameraReadout({ zoom: 9, bearing: 23, pitch: 0 }, 'true', 16)).toBe('z 9.0  ↻ 023° T')
    // Declination 16° east: true 023° is magnetic 007°.
    expect(cameraReadout({ zoom: 9, bearing: 23, pitch: 0 }, 'magnetic', 16)).toBe('z 9.0  ↻ 007° M')
    expect(cameraReadout({ zoom: 9, bearing: -170, pitch: 0 }, 'magnetic', -8)).toBe('z 9.0  ↻ 198° M')
  })

  it('shows the bearing only once the camera is turned, and leaves out one it cannot convert', () => {
    expect(cameraReadout({ zoom: 9, bearing: 0, pitch: 0 }, 'magnetic', 16)).toBe('z 9.0')
    expect(cameraReadout({ zoom: 9, bearing: 40, pitch: 10 }, 'magnetic', Number.NaN)).toBe('z 9.0  ∠ 10°')
  })
})

describe('followDeclination', () => {
  function fakeMap(center: { lng: number; lat: number }) {
    const handlers = new Map<string, () => void>()
    const map = {
      center,
      on: vi.fn((type: string, handler: () => void) => handlers.set(type, handler)),
      off: vi.fn((type: string) => handlers.delete(type)),
      getCenter: vi.fn(() => map.center),
      fire: (type: string) => handlers.get(type)?.(),
      handlers,
    }
    return map
  }

  it('works the declination out at the centre once now and once per moveend, on the date given', () => {
    const date = new Date(Date.UTC(2026, 11, 18))
    const map = fakeMap({ lng: -122.75, lat: 53.92 })
    const seen: number[] = []
    const stop = followDeclination(
      map as unknown as MapLibreGL.Map,
      (value) => seen.push(value),
      () => date,
    )
    expect(seen).toEqual([magneticDeclination(53.92, -122.75, date)])
    expect([...map.handlers.keys()]).toEqual(['moveend'])

    map.center = { lng: -118.2, lat: 51 }
    map.fire('moveend')
    expect(seen).toEqual([magneticDeclination(53.92, -122.75, date), magneticDeclination(51, -118.2, date)])
    expect(map.getCenter).toHaveBeenCalledTimes(2)

    stop()
    expect(map.handlers.size).toBe(0)
  })
})
