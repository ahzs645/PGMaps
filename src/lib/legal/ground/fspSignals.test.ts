import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaults } from '@/lib/legal/library'
import { parseFspText } from '../fspText'
import { fspSignals } from './fspSignals'
import type { FspUnit } from './fspUnits'

const text = (id: string) =>
  parseFspText(
    JSON.parse(
      readFileSync(
        new URL(`../../../../packages/legal-rules/catalogue/fsp/bc.fsp.${id}.json`, import.meta.url),
        'utf8',
      ),
    ),
  )
const fsp11 = text('11')
const fsp24 = text('24')
const fppr = defaults.filter((p) => p.id === 'bc.fppr')
const unit = (fspId: string, fduId: string, extra: Partial<FspUnit> = {}): FspUnit => ({
  fspId,
  fduId,
  status: 'APPROVED',
  overlapHa: 12.34,
  sharePercent: 40,
  ...extra,
})

describe('a plan’s strategy beside the §12.4 claim', () => {
  it('quotes FSP 11’s s. 9 provision for its multi-holder unit, on each landscape-level rule, as evidence only', () => {
    const signals = fspSignals([unit('11', '24606')], [fsp11], fppr, '2026-11-30')
    expect(signals.map((s) => s.rule).sort()).toEqual(['adjacency', 'limit-40', 'limit-60'])
    for (const s of signals) {
      expect(s).toMatchObject({ pack: 'bc.fppr', exception: 'fsp-result', evidenceOnly: true, date: '2026-11-30' })
      expect(s.row).toBe('The plan’s result or strategy and the area it applies to')
      expect(s.record).toContain('5.5')
      expect(s.text).toContain('FSP 11’s FDU A covers 12.3 ha of the shape (40.0%)')
      expect(s.text).toContain('paragraph 5.1.2.')
      expect(s.text).not.toContain('Table 8')
    }
  })

  it('quotes a unit’s own provision: FSP 24’s FDU 3 adopts FPPR ss. 64 and 65', () => {
    const [signal] = fspSignals([unit('24', '25018', { amendment: '26', status: 'PREVIOUS' })], [fsp24], fppr).filter(
      (s) => s.rule === 'limit-60',
    )
    expect(signal.record).toBe('FSP 24, Amendment 26, 5.1.2.4.3')
    expect(signal.text).toContain('Section 64 and 65 of the FPPR.')
    expect(signal.date).toBeUndefined()
  })

  it('never quotes amendment 26 for an unverified, missing, conflicting or submitted edition', () => {
    const pg = (amendment?: string, status = 'APPROVED') => unit('24', '25018', { amendment, status })
    expect(fspSignals([pg('26')], [fsp24], fppr, undefined, { id: '24', amendment: '27' })).toEqual([])
    for (const units of [[pg('27')], [pg('28')], [pg()], [pg('26', 'SUBMITTED')], [pg('26'), pg('27')]]) {
      expect(fspSignals(units, [fsp24], fppr)).toEqual([])
    }
  })

  it('offers nothing for a sliver, a unit the file does not number, a plan not loaded, or a stand-level rule', () => {
    expect(fspSignals([unit('11', '24606', { sliver: true })], [fsp11], fppr)).toEqual([])
    expect(fspSignals([unit('11', '25261')], [fsp11], fppr)).toEqual([])
    expect(fspSignals([unit('11', '24606')], [], fppr)).toEqual([])
    expect(fspSignals([unit('11', '24606')], [fsp11], [])).toEqual([])
    const rules = fspSignals([unit('11', '24606')], [fsp11], fppr).map((s) => s.rule)
    expect(rules).not.toContain('retention-block')
  })
})
