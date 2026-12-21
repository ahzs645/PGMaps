import { readBankfull } from './channelSection'
import { describe, it, expect } from 'vitest'
import { screenStream, passageComponents, readReachHydrology } from './streamScreen'
import { screenCorridor, screenIntersections } from './corridorScreen'
import { terrainNetwork, drainageContacts } from './terrainScreen'
import { EMPTY_STREAM_ASSESSMENT as unknowns, suggestRiparianClass } from './streamClass'
import type { Coordinate, SurfaceGrid } from './surfaceGrid'

describe('BC stream evidence', () => {
  it.each([
    [1.49, 'S4', 'S6'],
    [1.5, 'S3', 'S6'],
    [3, 'S3', 'S6'],
    [3.01, 'S3', 'S5'],
    [5, 'S2', 'S5'],
    [20, 'S2', 'S5'],
    [21, 'S1-B', 'S5'],
  ] as const)('keeps both outcomes at %s m', (channelWidthM, ifFishOrWatershed, ifNeither) => {
    const assessment = { ...unknowns, channelWidthM }
    expect(screenStream({ assessment })).toMatchObject({
      candidate: null,
      alternatives: { ifFishOrWatershed, ifNeither },
    })
    expect(screenStream({ assessment: { ...assessment, fish: 'absent-assessed' } }).candidate).toBeNull()
    expect(
      screenStream({ assessment: { ...assessment, fish: 'absent-assessed', communityWatershed: 'inside' } }).candidate,
    ).toBe(ifFishOrWatershed)
    expect(
      screenStream({ assessment: { ...assessment, fish: 'absent-assessed', communityWatershed: 'outside' } }).candidate,
    ).toBe(ifNeither)
  })
  it('requires the kilometre reading for S1-A and retains the source class', () => {
    const assessment = { ...unknowns, fish: 'present' as const, channelWidthM: 25, importedClass: 'S2' }
    expect(screenStream({ assessment })).toMatchObject({ candidate: 'S1-B', importedClass: 'S2' })
    expect(screenStream({ assessment: { ...assessment, oneKmAverageWidthM: 100 } }).candidate).toBe('S1-A')
  })
  it('uses measured width first, retains unresolved fish and withholds an unmatched class', () => {
    const reach = readReachHydrology({ upstream_area_ha: 33.74562548, map_upstream: 820 })
    expect(screenStream({ reach }).widthM).toBeCloseTo(0.76713, 4)
    expect(screenStream({ reach: { upstreamAreaHa: 123 } }).widthM).toBeNull()
    expect(screenStream({ reach, assessment: { ...unknowns, channelWidthM: 5, widthBasis: 'field' } })).toMatchObject({
      widthM: 5,
      estimate: false,
      nearEdgesM: [],
      candidate: null,
    })
    expect(screenStream({ reach: { channelWidthM: 1.49 } }).nearEdgesM).toContain(1.5)
    expect(readReachHydrology({ channel_width: -9999, map_upstream: Infinity })).toBeUndefined()
    for (const importedClass of ['NCD', 'NVC'])
      expect(screenStream({ reach, assessment: { ...unknowns, importedClass } })).toMatchObject({
        excluded: true,
        widthM: null,
        candidate: null,
      })
  })
  it('checks individual PSCIS components without interpreting missing readings as zero', () => {
    expect(passageComponents({})).toEqual({ width: null, length: null, drop: null, slope: null })
    expect(passageComponents({ ratio: 0.99, lengthM: 14.9, slopePercent: 0.99, outletDropM: 0.14 })).toEqual({
      width: 0,
      length: 0,
      drop: 0,
      slope: 0,
    })
    expect(passageComponents({ ratio: 1, lengthM: 15, slopePercent: 1, outletDropM: 0.15 })).toEqual({
      width: 3,
      length: 3,
      drop: 5,
      slope: 5,
    })
    expect(passageComponents({ ratio: 1.3, lengthM: 30, slopePercent: 3, outletDropM: 0.3 })).toEqual({
      width: 6,
      length: 6,
      drop: 10,
      slope: 10,
    })
  })
})
const feature = { id: 'a', kind: 'stream', geometry: { coordinates: [] }, reachHydrology: { channelWidthM: 1.3 } }
const crossing = { kind: 'stream', featureId: 'a', chainage: 50, coordinate: [0, 0] as Coordinate, name: 'Creek' }
const pipe = { sourceFeatureId: 'a', diameterM: 1, lengthM: 20, inletInvertM: 5, outletInvertM: 4.8, chainage: 50 }
it('needs a unique pipe on this reach, and does not infer outlet drop from inverts', () => {
  const read = (pipes: Parameters<typeof screenIntersections>[2], crossings = [crossing]) =>
    screenIntersections([feature], crossings, pipes)[0]
  expect(read([pipe])).toMatchObject({ widthRatio: 1.3, components: { slope: 5, width: 6, length: 3, drop: null } })
  for (const changes of [
    { sourceFeatureId: 'b' },
    { kind: 'cross-drain' },
    { shape: 'open-bottom-arch' },
    { barrels: 2 },
    { chainage: 66 },
  ]) {
    expect(read([{ ...pipe, ...changes }]).widthRatio).toBeNull()
  }
  expect(read([pipe, pipe]).widthRatio).toBeNull()
  expect(read([pipe], [crossing, { ...crossing, chainage: 61 }]).widthRatio).toBeNull()
})
it('propagates boundary and missing cells downstream and groups adjacent high-flow samples', () => {
  const grid: SurfaceGrid = {
    origin: [0, 6],
    height: 7,
    width: 7,
    cellM: 1,
    values: Float64Array.from({ length: 49 }, (_, i) => 10 * Math.abs((i % 7) - 3) - Math.floor(i / 7)),
  }
  const net = terrainNetwork(grid)
  const line: Coordinate[] = [
    [0, 1],
    [3, 1],
    [6, 1],
  ]
  const { contacts, gaps } = drainageContacts(net, line, 0.001)
  expect(gaps).toBe(false)
  expect(contacts).toHaveLength(1)
  expect(contacts[0]).toMatchObject({ limited: true, xy: [3, 1] })
  grid.values[38] = NaN
  const broken = terrainNetwork(grid)
  expect(broken.read(38)).toBeNull()
  expect(drainageContacts(broken, line, 0.001).gaps).toBe(true)
})
it('keeps the mapped review if ground fails', () => {
  const result = screenCorridor({
    line: [
      [0, 0],
      [1, 0],
    ],
    toLonLat: (p) => p,
    terrain: { elevationAt: () => NaN },
    options: { resolutionM: 10 },
    features: [feature],
    intersections: [crossing],
  })
  expect(result.mapped[0].passage).toBe('fish status unknown')
  expect(result.ground).toBeUndefined()
  expect(result.error).toMatch(/ground/)
})
it('does not promote a bench read from 1 m terrain into a channel width', () => {
  const samples = Array.from({ length: 41 }, (_, i) => {
    const offsetM = i - 20,
      d = Math.abs(offsetM)
    return { offsetM, elevationM: d <= 2 ? 0.5 * d : 1 + 0.01 * (d - 2) }
  })
  const reading = readBankfull({ samples, centre: [-122, 54], downstreamBearingDeg: 180, spacingM: 1, cellSizeM: 1 })
  expect(reading.state).toBe('read')
  expect(reading.usable).toBe(false)
})

it.each(['HC-NCD', ' hc ncd ', 'HCNCD', 'HC‑NCD', 'HC_NCD'])(
  'keeps %s out of stream width and class suggestions',
  (importedClass) => {
    const assessment = {
      ...unknowns,
      importedClass,
      channelWidthM: 1.2,
      fish: 'absent-assessed' as const,
      communityWatershed: 'outside' as const,
    }
    expect(suggestRiparianClass(assessment).riparianClass).toBeNull()
    const result = screenStream({ assessment, reach: { channelWidthM: 4 }, diameterM: 0.6 })
    expect(result).toMatchObject({
      importedClass,
      excluded: true,
      widthM: null,
      widthRatio: null,
      constriction: null,
      candidate: null,
      nearEdgesM: [],
    })
    expect(result.alternatives).toBeUndefined()
    expect(result.outstanding.join(' ')).toContain('fish access')
  },
)
