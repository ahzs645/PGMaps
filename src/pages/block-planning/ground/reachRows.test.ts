import { describe, expect, it } from 'vitest'
import { groundInstrument } from '@/lib/legal/groundInstruments'
import { harvestReach, type ReachRow } from './reachRows'

const instrument = groundInstrument('fsp-forest-development-unit')!
const row = (key: string, state: ReachRow['reach']['harvest']['state'], share: number | null): ReachRow => ({
  key,
  instrument,
  title: key,
  sub: '',
  share,
  reach: { ...instrument.reach, harvest: { ...instrument.reach.harvest, state } },
  binds: instrument.binds,
})

describe('harvestReach', () => {
  it('puts what governs a harvest first, then the widest, and counts what cannot reach one', () => {
    const { bearing, others } = harvestReach([
      row('wide-unknown', 'unknown', 100),
      row('none', 'no-reach', 100),
      row('narrow-governs', 'governs', 2),
      row('conditions', 'conditions', 40),
      row('wide-governs', 'governs', 90),
    ])
    expect(bearing.map((r) => r.key)).toEqual(['wide-governs', 'narrow-governs', 'conditions', 'wide-unknown'])
    expect(others).toBe(1)
  })

  it('keeps an instrument whose terms are unknown, and one with no area to share', () => {
    const { bearing, others } = harvestReach([row('unknown', 'unknown', null)])
    expect(bearing).toHaveLength(1)
    expect(others).toBe(0)
  })
})
