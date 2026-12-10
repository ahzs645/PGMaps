import { describe, expect, it } from 'vitest'
import { federalAssessmentChecks } from './federalAssessment'
import type { PitCheckContext } from './types'

const issued = '2026-11-12'
const newPit = { 'federal-pit-kind': 'new' }
const expansion = { 'federal-pit-kind': 'expansion' }
function screen(answers: PitCheckContext['answers'], date = issued) {
  return federalAssessmentChecks({ part: 'pit', answers, date })[0]
}

describe('federal designation of stone quarries and sand or gravel pits', () => {
  it('reviews the whole project once and asks for a federal capacity basis', () => {
    expect(federalAssessmentChecks({ part: 'access', date: issued, answers: {} })).toEqual([])
    expect(screen({ ...newPit, 'ea-peak-annual-tonnes': '4000000' }).status).toBe('unknown')
    expect(screen({}).inputs?.map((input) => input.id)).toEqual(['federal-pit-kind'])
    expect(screen(expansion).inputs?.map((input) => input.id)).toEqual([
      'federal-pit-kind',
      'federal-pit-capacity',
      'federal-pit-existing-area',
      'federal-pit-proposed-area',
    ])
  })
  it('includes 3,500,000 t/year and distinguishes Agency screening from an assessment decision', () => {
    expect(screen({ ...newPit, 'federal-pit-capacity': '3499999' }).status).toBe('not-triggered')
    const onThreshold = screen({ ...newPit, 'federal-pit-capacity': '3.5e6' })
    expect(onThreshold.status).toBe('review')
    expect(onThreshold.detail).toContain('decision on whether an assessment is required')
    expect(onThreshold.sources.some((s) => s.url.endsWith('#1194201'))).toBe(true)
    for (const invalid of ['', '-1', '3,500,000', 'Infinity']) {
      expect(screen({ ...newPit, 'federal-pit-capacity': invalid }).status).toBe('unknown')
    }
  })
  it.each([
    ['0.1', '0.15', '3500000', 'review'],
    ['100', '149.999', '4000000', 'not-triggered'],
    ['100', '150', '3499999', 'not-triggered'],
    ['100', '150', '', 'unknown'],
    ['', '150', '3500000', 'unknown'],
    ['0', '150', '3500000', 'unknown'],
    ['100', '0', '3500000', 'unknown'],
    ['100', '125', '', 'not-triggered'],
  ])('evaluates both expansion limbs with areas %s to %s and capacity %s', (from, to, annual, expected) => {
    expect(
      screen({
        ...expansion,
        'federal-pit-existing-area': from,
        'federal-pit-proposed-area': to,
        'federal-pit-capacity': annual,
      }).status,
    ).toBe(expected)
  })
  it('keeps other editions open and preserves the observed capacity against the linked text', () => {
    const above = { ...newPit, 'federal-pit-capacity': '3500000' }
    expect(screen(above, '2020-01-01')).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('2020-01-01'),
    })
    expect(screen(above, '2026-12-09')).toMatchObject({
      status: 'review',
      detail: expect.stringContaining('current to 2026-11-12'),
    })
    expect(screen({ ...newPit, 'federal-pit-capacity': '1' }, '2026-12-09')).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('falls below'),
    })
    expect(screen(above, '2030-01-01')).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('2030-01-01'),
    })
  })
})
