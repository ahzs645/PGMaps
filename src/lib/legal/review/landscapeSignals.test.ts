import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { evidenceRows } from '@/lib/legal/readingAids'
import { landscapeSignals, type LandscapeReview } from './landscapeSignals'
import { measured } from './measurements'
import type { ReviewCase } from './reviewCase'

const order = defaults.find((p) => p.id === 'bc.pgtsa.biodiversity' && p.version === '1.3.0')!
const fppr = defaults.find((p) => p.id === 'bc.fppr' && p.version === '1.3.0')!
const DATE = '2026-11-27'
const review = (facts: { id: string; value: number | boolean }[]): ReviewCase => ({
  selected: [releaseKey(order)],
  date: DATE,
  sets: {
    [releaseKey(order)]: {
      format: 'pgmaps-legal-facts/v1',
      pack: order.id,
      version: order.version,
      source: 'Entered in the test',
      facts: facts.map((f) => ({ ...f, evidence: 'Entered in the test' })),
    },
  },
})
const landscape = (r: ReviewCase, extra: Partial<LandscapeReview> = {}): LandscapeReview => ({
  name: 'Landscape case “Test”',
  review: r,
  packs: [order],
  measures: [],
  ...extra,
})

describe('a landscape review’s figure beside a block claim', () => {
  it('offers the entered distribution figure and its finding to the 60 ha limit’s §12.4 claim, as evidence only', () => {
    const [signal] = landscapeSignals(
      landscape(
        review([
          { id: 'applicable', value: true },
          { id: 'patch-distance-growth', value: 3.25 },
        ]),
      ),
      DATE,
    )
    expect(signal).toMatchObject({ pack: 'bc.fppr', rule: 'limit-60', exception: 'fsp-result', evidenceOnly: true })
    expect(signal.text).toContain('3.25 points')
    expect(signal.text).toContain('“Young-forest distribution as a whole”: needs review')
    const rule = fppr.rules.find((r) => r.id === 'limit-60')!
    expect(evidenceRows(fppr, rule, 'fsp-result', DATE)).toContain(signal.row)
  })

  it('takes a measured figure the way the planner’s review does', () => {
    const [signal] = landscapeSignals(
      landscape(review([{ id: 'applicable', value: true }]), {
        measures: undefined,
        measurements: [measured('pg-2005-buffer-v1', 'distance-growth', -1.5, 'Run for 2030')],
      }),
      DATE,
    )
    expect(signal.text).toContain('-1.5 points (Run for 2030)')
    expect(signal.text).toContain('not triggered')
  })

  it('offers nothing without a figure, a landscape review, or a date the aid holds', () => {
    expect(landscapeSignals(landscape(review([{ id: 'applicable', value: true }])), DATE)).toEqual([])
    expect(landscapeSignals(undefined, DATE)).toEqual([])
    expect(landscapeSignals(landscape(review([{ id: 'patch-distance-growth', value: 3 }])), '2004-10-19')).toEqual([])
  })
})
