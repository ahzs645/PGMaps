import { describe, expect, it } from 'vitest'
import { BURNT_TINT, burntStands, withBurntStands } from './burntStands'
import type { TreeInstance } from './forest'
import type { SceneFire } from './sceneCover'

const BOX: [number, number, number, number] = [-123, 53, -122, 54]
const square = (west: number, south: number, side: number): SceneFire['geometry'] => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [west + side, south],
      [west + side, south + side],
      [west, south + side],
      [west, south],
    ],
  ],
})
const tree = (lng: number, lat: number, heightMeters = 20) =>
  ({ lng, lat, heightMeters, elevationMeters: 0, tone: 0.5 }) as TreeInstance

describe('burnt stands', () => {
  const fires: SceneFire[] = [{ geometry: square(-122.8, 53.2, 0.2), year: 2018 }]

  it('kills the trees inside a recent perimeter and no others', () => {
    const burnt = burntStands(fires, BOX, 2026)!
    expect(burnt(tree(-122.7, 53.3))).toBe(true)
    expect(burnt(tree(-122.5, 53.3))).toBe(false)
  })

  it('leaves the stand that came up since the fire alive', () => {
    const burnt = burntStands(fires, BOX, 2026)!
    expect(burnt(tree(-122.7, 53.3, 3))).toBe(false)
    expect(burnt(tree(-122.7, 53.3, 6))).toBe(true)
  })

  it('goes by the scene’s year: not before the fire, nor once it has greened up', () => {
    expect(burntStands(fires, BOX, 2017)).toBeNull()
    expect(burntStands(fires, BOX, 2018)).not.toBeNull()
    expect(burntStands(fires, BOX, 2037)).not.toBeNull()
    expect(burntStands(fires, BOX, 2038)).toBeNull()
  })

  it('goes by the latest burn where two overlap', () => {
    const twice: SceneFire[] = [{ geometry: square(-122.8, 53.2, 0.2), year: 2008 }, ...fires]
    // Taller than eight years of growth, shorter than eighteen: killed in 2018.
    expect(burntStands(twice, BOX, 2026)!(tree(-122.7, 53.3, 6))).toBe(true)
  })

  it('marks the dead and changes a colour, nothing else', () => {
    const patch = [tree(-122.7, 53.3), tree(-122.5, 53.3)]
    const drawn = withBurntStands(patch, burntStands(fires, BOX, 2026))
    expect(drawn[0]).toEqual({ ...patch[0], state: 'dead', tint: BURNT_TINT })
    expect(drawn[1]).toBe(patch[1])
    expect(patch[0].tint).toBeUndefined()
    expect(patch[0].state).toBeUndefined()
  })

  it('hands an unburnt patch back as it is, so nothing is uploaded again', () => {
    const patch = [tree(-122.5, 53.3)]
    expect(withBurntStands(patch, burntStands(fires, BOX, 2026))).toBe(patch)
    expect(withBurntStands(patch, null)).toBe(patch)
  })

  it('leaves a treatment colour readable', () => {
    const marked = { ...tree(-122.7, 53.3), tint: [1, 0, 0] as const }
    expect(withBurntStands([marked], burntStands(fires, BOX, 2026))[0]).toEqual({ ...marked, state: 'dead' })
  })
})
