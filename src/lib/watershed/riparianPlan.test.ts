import { expect, it } from 'vitest'
import clipping, { type MultiPolygon } from 'polygon-clipping'
import { readStreamReach, reachClass } from './reachClass'
import { riparianOverlay, riparianPlan, type ReachFeature } from './riparianPlan'
import { assessmentFingerprint, EMPTY_STREAM_ASSESSMENT, RIPARIAN_RULES } from './streamClass'

function reach(id: string, code?: string, left = 0, right = 1): ReachFeature {
  return {
    id,
    kind: 'stream',
    name: id,
    geometry: {
      type: 'LineString',
      coordinates: [
        [-123 + left * 0.002, 49],
        [-123 + right * 0.002, 49],
      ],
    },
    streamAssessment: { ...EMPTY_STREAM_ASSESSMENT, importedClass: code },
    streamReach: { streamId: '1', reachId: id },
  }
}
it.each([
  ['S1A', 0, 100],
  ['S1-B', 50, 20],
  ['S2', 30, 20],
  ['S3', 20, 20],
  ['S4', 0, 30],
  ['S5', 0, 30],
  ['S6', 0, 20],
] as const)('maps %s while keeping status and order independent', (code, reserveM, managementM) => {
  const f = reach('r', code)
  f.streamReach = { streamOrder: 4 }
  expect(reachClass(f)).toMatchObject({
    group: ['S5', 'S6'].includes(code) ? 'S5–S6' : 'S1–S4',
    widths: { reserveM, managementM },
    basis: 'source',
    fish: 'unresolved',
    candidate: null,
  })
})
it('keeps generic S1 unresolved for widths and never substitutes order for class', () => {
  expect(reachClass(reach('r', 'S1')).widths).toBeUndefined()
  expect(
    reachClass({ ...reach('a'), streamReach: { streamOrder: 3 }, reachHydrology: { channelWidthM: 3 } }),
  ).toMatchObject({ group: 'unknown', code: null })
})
it('models the HM50 non-fish community watershed case with a test width under 1.5 m', () => {
  const f = reach('r')
  f.streamAssessment = { channelWidthM: 1, fish: 'absent-assessed', communityWatershed: 'inside' }
  expect(reachClass(f)).toMatchObject({ code: 'S4', group: 'S1–S4', basis: 'provisional' })
  expect(riparianPlan([f]).features[0].properties?.label).toContain('S4?')
})
it('preserves AN03 p. 45 widths, including explicit zeroes only on the listed NCDs', () => {
  const rows = [
    ['A', 'S5', 30],
    ['D', 'S6', 20],
    ['E', 'S6', 20],
    ['6', 'NCD', 0],
    ['7', 'NCD', 0],
    ['8', 'NCD', 0],
  ] as const
  for (const [id, code, m] of rows) {
    const f = reach(id, code)
    f.streamReach = readStreamReach({ reserveM: 0, managementM: m })
    expect(reachClass(f)).toMatchObject({ widths: { reserveM: 0, managementM: m }, flags: [] })
  }
  expect(reachClass(reach('8', 'NCD')).widths).toBeUndefined()
})
it('uses an explicit review only on its original evidence, preserves plan widths and detects disagreements', () => {
  const f = reach('r', 'S6')
  f.streamReach = { reserveM: 5, managementM: 18 }
  const assessment = { ...EMPTY_STREAM_ASSESSMENT, channelWidthM: 3, fish: 'present' as const, importedClass: 'S6' }
  f.streamAssessment = {
    ...assessment,
    reviewedClass: 'S3',
    reviewedRules: RIPARIAN_RULES.id + '@' + RIPARIAN_RULES.consolidatedTo,
    reviewedFingerprint: assessmentFingerprint(assessment, f.geometry.coordinates),
  }
  expect(reachClass(f)).toMatchObject({ code: 'S3', basis: 'reviewed', widths: { reserveM: 20, managementM: 20 } })
  const moved = reachClass({ ...f, geometry: reach('r', 'S6', 1, 2).geometry })
  expect(moved).toMatchObject({ basis: 'source', widths: { reserveM: 5, managementM: 18 } })
  expect(moved.flags).toEqual(
    expect.arrayContaining(['Review expired', 'Check class against evidence', 'Plan widths differ from s. 47']),
  )
})
it('shows only explicit reach joins and fish sensitive zones and removes reserve from all management polygons', () => {
  const branch = reach('r3', 'S6', 1, 3)
  branch.streamReach = { streamId: '2', reachId: 'r3', fishSensitive: true }
  const data = riparianPlan([reach('r1', 'S3'), reach('r2', 'S4', 2, 1), branch, reach('r4', 'S4', 4, 5)])
  const byRole = (s: string) => data.features.filter((f) => f.properties?.role === s)
  expect(byRole('break')).toHaveLength(1)
  expect(byRole('end')).toHaveLength(2)
  const polygons = (key: string) => (byRole(key)[0].geometry as GeoJSON.MultiPolygon).coordinates as MultiPolygon
  expect(polygons('reserve')).toHaveLength(1)
  expect(clipping.intersection(polygons('reserve'), polygons('management'))).toEqual([])
})
it('keeps the Huu-ay-aht verification flag and refuses incomplete or invalid widths', () => {
  expect(readStreamReach({ stream_id: 17, reach_id: 'R1', Chk_class: 'Y', STREAM_ORDER: 3 })).toEqual({
    streamId: '17',
    reachId: 'R1',
    streamOrder: 3,
    verificationRequired: true,
  })
  expect(readStreamReach({ Chk_class: 'N', class: 'S5' })).toBeUndefined()
  for (const raw of [{ reserveM: 0 }, { reserveM: -1, managementM: 5 }, { reserveM: 0, managementM: NaN }])
    expect(() => readStreamReach(raw)).toThrow()
})

it('leaves a context with no reach evidence to the standard map legend and symbology', () => {
  const bare = { ...reach('r'), streamAssessment: undefined, streamReach: undefined }
  expect(riparianOverlay([bare]).features).toHaveLength(0)
  expect(riparianOverlay([bare, reach('r2', 'S3')]).features[0].properties?.symbol).toBe('unknown')
})

it('exports the connected drainage code and the original text without prescribing widths', () => {
  const f = reach('1', 'hc–ncd')
  expect(reachClass(f)).toMatchObject({ code: 'HC-NCD', group: 'drainage', basis: 'source', flags: [] })
  expect(riparianPlan([f]).features[0].properties).toMatchObject({
    code: 'HC-NCD',
    sourceClass: 'hc–ncd',
    symbol: 'drainage',
    rrzM: null,
    rmzM: null,
  })
  expect(reachClass(reach('2', 'possible HC-NCD')).flags).toContain('Unrecognized source class')
})
