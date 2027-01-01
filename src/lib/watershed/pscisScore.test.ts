import { readFileSync } from 'node:fs'
import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import {
  FIX_OPEN_BOTTOM,
  FIX_STREAMBED_SIMULATION,
  barrierResult,
  roundHalfMetre,
  scorePassage,
  streamWidthRatio,
  suggestCrossingFix,
  type CrossingType,
  type PassageMeasurements,
} from './pscisScore'

/**
 * 101 of the province's scored PSCIS culvert assessments (`WHSE_FISH.PSCIS_ASSESSMENT_SVW`, Open
 * Government Licence – British Columbia), as New Graph's Fraser 2025 report read them
 * (`fish_passage_fraser_2025_reporting/data/bcfishpass.sqlite`, CC0): up to four of each pattern of
 * missing measurements, embedment answer and result, so every rule the province applies is here.
 */
type Row = Record<string, string>
const csv = readFileSync(new URL('./fixtures/pscis-assessments-fraser-2025.csv', import.meta.url), 'utf8').trim()
const [header, ...lines] = csv.split('\n').map((l) => l.split(','))
const rows: Row[] = lines.map((l) => Object.fromEntries(header.map((h, i) => [h, l[i]])))
const num = (v: string | null | undefined) => (v === '' || v == null ? null : Number(v))

function measurements(r: Record<string, unknown>): PassageMeasurements {
  const n = (k: string) => {
    const v = r[k]
    return v === '' || v == null ? null : Number(v)
  }
  const e = r.continuous_embeddedment_ind
  return {
    crossingType: String(r.crossing_type_code) as CrossingType,
    diameterM: n('diameter_or_span'),
    lengthM: n('length_or_width'),
    embedded: e === 'Y' ? true : e === 'N' ? false : null,
    embedmentDepthM: n('average_depth_embededdment'),
    outletDropM: n('outlet_drop'),
    slopePercent: n('culvert_slope'),
    channelWidthM: n('downstream_channel_width'),
  }
}

const RESULT = { PASSABLE: 'Passable', POTENTIAL: 'Potential', BARRIER: 'Barrier' } as const

describe('PSCIS fish passage score', () => {
  it('reproduces every published final score and result in the sample', () => {
    expect(rows).toHaveLength(101)
    for (const r of rows) {
      const s = scorePassage(measurements(r))
      expect(s.final, r.stream_crossing_id).toBe(num(r.final_score))
      expect(s.result, r.stream_crossing_id).toBe(RESULT[r.barrier_result_code as keyof typeof RESULT])
    }
  })

  it('matches each published component score wherever the province printed one', () => {
    const pairs = [
      ['stream_width_ratio_score', 'streamWidthRatio'],
      ['culvert_length_score', 'length'],
      ['embed_score', 'embedment'],
      ['outlet_drop_score', 'outletDrop'],
      ['culvert_slope_score', 'slope'],
    ] as const
    let compared = 0
    for (const r of rows) {
      const s = scorePassage(measurements(r))
      for (const [column, key] of pairs) {
        if (r[column] === '') continue
        compared++
        expect(s.scores[key], `${r.stream_crossing_id} ${column}`).toBe(num(r[column]))
      }
      if (r.stream_width_ratio !== '')
        // The province prints three places (2.075), fpr and this two (2.07).
        expect(Math.abs(s.streamWidthRatio! - Number(r.stream_width_ratio))).toBeLessThanOrEqual(0.0051)
    }
    expect(compared).toBeGreaterThan(400)
  })

  it("scores missing measurements low under fpr's rule, which misses the province's totals", () => {
    const fprMatches = rows.filter((r) => scorePassage(measurements(r), 'fpr').final === num(r.final_score)).length
    // The sample is weighted towards missing measurements; over all 1,086 it is 916 (see the full test).
    expect(fprMatches).toBeLessThan(rows.length)
    const blank: PassageMeasurements = {
      crossingType: 'CBS',
      diameterM: null,
      lengthM: null,
      embedded: null,
      embedmentDepthM: null,
      outletDropM: null,
      slopePercent: null,
      channelWidthM: null,
    }
    expect(scorePassage(blank, 'fpr').final).toBe(0)
    expect(scorePassage(blank).final).toBe(3 + 0 + 5 + 5 + 5)
    expect(scorePassage(blank).missing).toEqual(['streamWidthRatio', 'length', 'embedment', 'outletDrop', 'slope'])
  })

  it('bands each measurement at the protocol limits', () => {
    const base: PassageMeasurements = {
      crossingType: 'CBS',
      diameterM: 1,
      lengthM: 14.99,
      embedded: true,
      embedmentDepthM: 0.3,
      outletDropM: 0.149,
      slopePercent: 0.99,
      channelWidthM: 0.99,
    }
    expect(scorePassage(base).final).toBe(0)
    expect(scorePassage({ ...base, lengthM: 15 }).scores.length).toBe(3)
    expect(scorePassage({ ...base, lengthM: 30 }).scores.length).toBe(6)
    expect(scorePassage({ ...base, outletDropM: 0.15 }).scores.outletDrop).toBe(5)
    expect(scorePassage({ ...base, outletDropM: 0.3 }).scores.outletDrop).toBe(10)
    expect(scorePassage({ ...base, slopePercent: 1 }).scores.slope).toBe(5)
    expect(scorePassage({ ...base, slopePercent: 3 }).scores.slope).toBe(10)
    expect(scorePassage({ ...base, channelWidthM: 1 }).scores.streamWidthRatio).toBe(3)
    expect(scorePassage({ ...base, channelWidthM: 1.3 }).scores.streamWidthRatio).toBe(6)
    // Embedment: 0.3 m is 30 % of a 1 m pipe, deep enough; 0.2 m or a 20 % share is not; none is 10.
    expect(scorePassage({ ...base, embedmentDepthM: 0.29 }).scores.embedment).toBe(5)
    expect(scorePassage({ ...base, diameterM: 1.5, channelWidthM: 1, embedmentDepthM: 0.3 }).scores.embedment).toBe(5)
    expect(scorePassage({ ...base, embedded: false }).scores.embedment).toBe(10)
    expect(streamWidthRatio(2, 0.9)).toBe(2.22)
    expect(streamWidthRatio(2, 0)).toBeNull()
  })

  it('reads results by structure type and the 15 / 19 limits', () => {
    expect(barrierResult('CBS', 14)).toBe('Passable')
    expect(barrierResult('CBS', 15)).toBe('Potential')
    expect(barrierResult('CBS', 19)).toBe('Potential')
    expect(barrierResult('CBS', 20)).toBe('Barrier')
    expect(barrierResult('OBS', 40)).toBe('Passable')
    expect(barrierResult('OTHER', 40)).toBe('Unknown')
  })
})

describe("fpr's suggested replacement (fpr_xfm_paw_xing_fix_size)", () => {
  // fpr's own tests, tests/testthat/test-fpr_xfm_paw_xing_fix_size.R (which check the fix; the spans follow its rules).
  it('suggests an open-bottom structure for a blocking crossing of a 2 m or wider channel', () => {
    // 4 m of fill is 1 m over 3: 15 + 3 × 1.
    expect(suggestCrossingFix('Barrier', 2.5, 4)).toEqual({ fix: FIX_OPEN_BOTTOM, spanM: 18 })
    expect(suggestCrossingFix('Potential', 3, 4)).toEqual({ fix: FIX_OPEN_BOTTOM, spanM: 18 })
    expect(suggestCrossingFix('Potential', 3, 2)).toEqual({ fix: FIX_OPEN_BOTTOM, spanM: 15 })
    expect(suggestCrossingFix('Passable', 2.2, 4)).toEqual({ fix: null, spanM: null })
    expect(suggestCrossingFix('Unknown', 1.8, 4)).toEqual({ fix: null, spanM: null })
    expect(suggestCrossingFix('Other', 2, 4)).toEqual({ fix: FIX_STREAMBED_SIMULATION, spanM: 3 })
  })

  it('simulates the streambed under deep fill on a narrow channel', () => {
    expect(suggestCrossingFix('Barrier', 3, 6)).toEqual({ fix: FIX_STREAMBED_SIMULATION, spanM: 4.5 })
    expect(suggestCrossingFix('Potential', 2.1, 10)).toEqual({ fix: FIX_STREAMBED_SIMULATION, spanM: 4.5 })
    expect(suggestCrossingFix('Barrier', 1.9, 6).fix).toBe(FIX_STREAMBED_SIMULATION)
    expect(suggestCrossingFix('Barrier', 3, 4).fix).toBe(FIX_OPEN_BOTTOM)
  })

  it('lengthens a bridge for fill over 3 m and for channels over 5 m', () => {
    // 15 + 3 × (4.5 − 3) = 19.5. A 9 m channel keeps 15 m (within 4 m of it); a 12 m one gets 15 + (12 − 5).
    expect(suggestCrossingFix('Barrier', 4, 4.5).spanM).toBe(19.5)
    expect(suggestCrossingFix('Barrier', 9, 2).spanM).toBe(15)
    expect(suggestCrossingFix('Barrier', 12, 2).spanM).toBe(22)
    expect(roundHalfMetre(15.75)).toBe(16)
    expect(roundHalfMetre(15.25)).toBe(15)
    expect(roundHalfMetre(15.3)).toBe(15.5)
  })
})

/** Every scored assessment the report read, from a local copy of its database (public, but 3 MB). */
const database = process.env.PGMAPS_FRASER_2025_BCFISHPASS_SQLITE
describe.skipIf(!database)('all PSCIS assessments in the Fraser 2025 report', () => {
  it('reproduces all 1,086 final scores; fpr matches 916', async () => {
    const SQL = await initSqlJs({
      wasmBinary: new Uint8Array(
        readFileSync(new URL('../../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url)),
      ).buffer,
    })
    const db = new SQL.Database(new Uint8Array(readFileSync(database!)))
    const [result] = db.exec('select * from pscis_assessment_svw where final_score is not null')
    const all = result.values.map((v) => Object.fromEntries(result.columns.map((c, i) => [c, v[i]])))
    expect(all).toHaveLength(1086)
    const province = all.filter((r) => scorePassage(measurements(r)).final === r.final_score).length
    const fpr = all.filter((r) => scorePassage(measurements(r), 'fpr').final === r.final_score).length
    expect(province).toBe(1086)
    expect(fpr).toBe(916)
  })
})
