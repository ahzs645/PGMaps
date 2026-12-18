import { describe, expect, it } from 'vitest'
import { isRecordedBridge, suggestCrossingStructure, type NearbyStructure } from './crossingStructure'

const near = (s: Partial<NearbyStructure> & Pick<NearbyStructure, 'source' | 'code'>): NearbyStructure => ({
  status: null,
  distanceM: 5,
  id: '1',
  ...s,
})

describe('likely bridge or culvert at a crossing', () => {
  it('calls a small stream with nothing recorded a likely culvert', () => {
    const s = suggestCrossingStructure({ streamOrder: 2, edgeType: 1000, nearby: [] })
    expect(s).toEqual({ kind: 'culvert', reasons: [], others: [], notes: [] })
  })

  it('calls order 6 and more a likely bridge', () => {
    expect(suggestCrossingStructure({ streamOrder: 5, edgeType: 1000, nearby: [] }).kind).toBe('culvert')
    const s = suggestCrossingStructure({ streamOrder: 6, edgeType: 1000, nearby: [] })
    expect(s.kind).toBe('bridge')
    expect(s.reasons[0]).toContain('order 6')
  })

  it('calls a stream mapped through a double-line river or lake a likely bridge, not a main-flow line', () => {
    for (const edgeType of [1200, 1250, 1300, 1350, 1400, 1450, 1475])
      expect(suggestCrossingStructure({ streamOrder: 1, edgeType, nearby: [] }).kind).toBe('bridge')
    for (const edgeType of [1000, 1050, 1100, 1150, 1410, 1425])
      expect(suggestCrossingStructure({ streamOrder: 1, edgeType, nearby: [] }).kind).toBe('culvert')
  })

  it('leaves the lake rule out for a pond under 1 ha, but keeps it for rivers and larger lakes', () => {
    const at = (kind: 'lake' | 'wetland' | 'man-made waterbody' | 'river', areaHa: number) =>
      suggestCrossingStructure({ streamOrder: 1, edgeType: 1400, nearby: [], waterbody: { key: 1, kind, areaHa } })
    // The training road near Prince George crosses a 0.13 ha pond (waterbody 329549259).
    const pond = at('lake', 0.1276)
    expect(pond.kind).toBe('culvert')
    expect(pond.reasons).toEqual([])
    expect(pond.notes).toEqual([
      'This 0.13 ha lake counts as a pond (under 1 ha), so it doesn’t trigger the bridge rule.',
    ])
    expect(at('wetland', 0.999).notes[0]).toContain('<1 ha wetland')
    expect(at('man-made waterbody', 0.003).notes[0]).toContain('<0.01 ha man-made waterbody')
    expect(at('wetland', 0.5).kind).toBe('culvert')
    expect(at('man-made waterbody', 0.99).kind).toBe('culvert')
    expect(at('lake', 1).reasons).toEqual(['Mapped through a 1.0 ha lake (FWA edge type 1400).'])
    expect(at('river', 0.4).reasons).toEqual(['Mapped through a 0.40 ha double-line river (FWA edge type 1400).'])
    // An unknown waterbody keeps bcfishpass's rule as it is; a recorded bridge still counts at a pond.
    expect(suggestCrossingStructure({ streamOrder: 1, edgeType: 1400, nearby: [], waterbody: null }).kind).toBe(
      'bridge',
    )
    const bridged = suggestCrossingStructure({
      streamOrder: 1,
      edgeType: 1400,
      nearby: [near({ source: 'pscis', code: 'OBS' })],
      waterbody: { key: 1, kind: 'lake', areaHa: 0.2 },
    })
    expect(bridged.kind).toBe('bridge')
    expect(bridged.notes).toHaveLength(1)
  })

  it('reads each source’s bridges by its own codes, within 15 m', () => {
    expect(isRecordedBridge(near({ source: 'mot', code: 'BRIDGE', status: 'OPEN/IN USE' }))).toBe(true)
    expect(isRecordedBridge(near({ source: 'mot', code: 'BRIDGE', status: 'REPLACED' }))).toBe(false)
    expect(isRecordedBridge(near({ source: 'mot', code: 'CULVERT' }))).toBe(false)
    expect(isRecordedBridge(near({ source: 'pscis', code: 'OBS', subtype: 'WOODBOX' }))).toBe(true)
    expect(isRecordedBridge(near({ source: 'pscis', code: 'CBS' }))).toBe(false)
    for (const code of ['B', 'C', 'E', 'F', 'O', 'R', 'V'])
      expect(isRecordedBridge(near({ source: 'road-atlas', code }))).toBe(true)
    expect(isRecordedBridge(near({ source: 'road-atlas', code: 'T' }))).toBe(false)
    expect(isRecordedBridge(near({ source: 'pscis', code: 'OBS', distanceM: 15.5 }))).toBe(false)
  })

  it('gives each recorded bridge as a reason and keeps the culverts aside for the reviewer', () => {
    const s = suggestCrossingStructure({
      streamOrder: 3,
      edgeType: 1000,
      nearby: [
        near({ source: 'pscis', code: 'CBS', subtype: 'ROUND', distanceM: 4, id: '123' }),
        near({ source: 'pscis', code: 'OBS', subtype: 'BRIDGE', distanceM: 9, id: '456' }),
        near({ source: 'road-atlas', code: 'U', distanceM: 2, id: '789' }),
      ],
    })
    expect(s.kind).toBe('bridge')
    expect(s.reasons).toEqual(['PSCIS crossing 456 · 9 m away, assessed as open-bottom (bridge).'])
    expect(s.others).toEqual([
      'Digital Road Atlas road 789 · 2 m away, structure code U.',
      'PSCIS crossing 123 · 4 m away, assessed as closed-bottom (round).',
    ])
  })
})

describe('railway bridges', () => {
  it('count within 10 m, as bcfishpass reads them', () => {
    expect(isRecordedBridge(near({ source: 'rail', code: 'Bridge', distanceM: 9 }))).toBe(true)
    expect(isRecordedBridge(near({ source: 'rail', code: 'Bridge', distanceM: 12 }))).toBe(false)
    expect(isRecordedBridge(near({ source: 'rail', code: 'Tunnel', distanceM: 2 }))).toBe(false)
    expect(
      suggestCrossingStructure({
        streamOrder: 2,
        edgeType: 1000,
        nearby: [near({ source: 'rail', code: 'Bridge', id: '7' })],
      }).reasons,
    ).toEqual(['Railway structure 7 · 5 m away, bridge.'])
  })
})
