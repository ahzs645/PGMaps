import { describe, expect, it } from 'vitest'
import {
  availabilityLabel,
  cdedAvailability,
  recommendDemSource,
  touchesBc,
  type DemAvailabilities,
  type DemAvailability,
} from './demSources'

const measured = (share: number): DemAvailability => ({ state: 'measured', share, how: 'test' })
const none: DemAvailability = { state: 'none', reason: 'nothing here' }
const checking: DemAvailability = { state: 'checking' }
const inBc: DemAvailability = { state: 'unchecked', reason: 'not checkable' }
const listed = (files: number, likelyEmpty = 0): DemAvailability => ({ state: 'listed', files, likelyEmpty })

/** What the checks found at the places probed on 7 December 2026 (guide `detail-dem.md`). */
const at = (found: Partial<DemAvailabilities>): DemAvailabilities => ({
  hrdem: none,
  lidarbc: none,
  gem15: measured(1),
  cded: inBc,
  ...found,
})

describe('the best terrain source for an area', () => {
  it('takes NRCan where its 1 m LiDAR covers the area: it loads directly', () => {
    // Prince George's riverside and uplands: every source holds terrain.
    const best = recommendDemSource(at({ hrdem: measured(1), lidarbc: listed(6) }))
    expect(best).toMatchObject({ id: 'hrdem', waiting: false })
    expect(best.reason).toContain('1 m airborne LiDAR over about 100%')
  })

  it('takes LidarBC where it lists tiles and NRCan has none', () => {
    // Near Mackenzie and Vanderhoof: LidarBC lists tiles, NRCan's outlines do not reach.
    const best = recommendDemSource(at({ lidarbc: listed(6) }))
    expect(best.id).toBe('lidarbc')
    expect(best.reason).toMatch(/LidarBC lists 6 bare-earth tiles here, where NRCan's mosaic has none/)
  })

  it('takes GEM-15 for screening where no LiDAR is published', () => {
    // The north of BC, and Washington State, where LidarBC and CDED publish nothing.
    expect(recommendDemSource(at({})).id).toBe('gem15')
    const abroad = recommendDemSource(at({ cded: none }))
    expect(abroad.id).toBe('gem15')
    expect(abroad.reason).toContain('good for screening routes, not for quantities')
  })

  it('keeps 1 m LiDAR over half the area or more, and GEM-15 below that', () => {
    // West of Prince George on the Fraser: NRCan's outlines reach 79% (its pixels 86%).
    expect(recommendDemSource(at({ hrdem: measured(0.79) }))).toMatchObject({ id: 'hrdem' })
    const thin = recommendDemSource(at({ hrdem: measured(0.3) }))
    expect(thin.id).toBe('gem15')
    expect(thin.reason).toContain('NRCan: about 30%')
    // With no other terrain, a little LiDAR is still the most there is.
    expect(recommendDemSource(at({ hrdem: measured(0.3), gem15: none })).id).toBe('hrdem')
  })

  it('passes over LidarBC tiles that all look empty here', () => {
    expect(recommendDemSource(at({ lidarbc: listed(3, 3) })).id).toBe('gem15')
    expect(recommendDemSource(at({ lidarbc: listed(3, 2) })).id).toBe('lidarbc')
  })

  it('names nothing over water, and never calls the unchecked CDED best there', () => {
    // Offshore: GEM-15, which covers nearly all land, publishes no cell.
    const water = recommendDemSource(at({ gem15: none }))
    expect(water).toMatchObject({ id: null, waiting: false })
    expect(water.reason).toMatch(/No source publishes terrain under this area/)
    // CDED only where GEM-15 could not be read at all.
    expect(recommendDemSource(at({ gem15: { state: 'failed', reason: 'offline' } })).id).toBe('cded')
    expect(recommendDemSource(at({ gem15: { state: 'failed', reason: 'offline' }, cded: none })).id).toBeNull()
  })

  it('waits for a better source still being checked, never for a lesser one', () => {
    expect(recommendDemSource(at({ hrdem: checking }))).toMatchObject({ id: null, waiting: true })
    expect(recommendDemSource(at({ lidarbc: checking }))).toMatchObject({ id: null, waiting: true })
    expect(recommendDemSource(at({ gem15: checking }))).toMatchObject({ id: null, waiting: true })
    // NRCan covering the area settles it, whatever is still being checked.
    expect(recommendDemSource(at({ hrdem: measured(1), lidarbc: checking, gem15: checking }))).toMatchObject({
      id: 'hrdem',
      waiting: false,
    })
  })

  it('takes NRCan for several blocks at once: the one source that downloads separate boxes', () => {
    const many = (reason: string): DemAvailability => ({ state: 'unavailable', reason })
    const best = recommendDemSource({
      hrdem: { state: 'unchecked', reason: 'checked per box' },
      lidarbc: many('one area'),
      gem15: many('one area'),
      cded: cdedAvailability(null),
    })
    expect(best).toMatchObject({ id: 'hrdem', waiting: false })
  })
})

describe('labels and places', () => {
  it('says how much of the area a source holds', () => {
    expect(availabilityLabel(measured(1))).toEqual({ text: 'Covers 100%', tone: 'success' })
    expect(availabilityLabel(measured(0.42))).toEqual({ text: 'Partial · 42%', tone: 'warning' })
    expect(availabilityLabel(measured(0.001)).text).toBe('Not here')
    expect(availabilityLabel(listed(1)).text).toBe('1 tile listed')
    expect(availabilityLabel(listed(2, 2)).text).toBe('Tiles look empty here')
    expect(availabilityLabel(inBc).text).toBe('Not checked')
    expect(availabilityLabel(checking).text).toBe('Checking…')
  })

  it('keeps LidarBC and CDED to British Columbia', () => {
    const square = (lon: number, lat: number): [number, number][] => [
      [lon, lat],
      [lon + 0.01, lat],
      [lon + 0.01, lat + 0.01],
      [lon, lat + 0.01],
    ]
    expect(touchesBc(square(-122.75, 53.9))).toBe(true)
    expect(touchesBc(square(-113, 53.5))).toBe(false)
    expect(cdedAvailability(square(-121, 47.6)).state).toBe('none')
    expect(cdedAvailability(square(-124, 57.5)).state).toBe('unchecked')
  })
})
