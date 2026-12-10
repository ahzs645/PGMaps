import { describe, expect, it } from 'vitest'
import type { GroundRead, ReadStatus } from '@/lib/legal/ground/groundRecord'
import { environmentChecks } from './environment'
import type { PitCheckContext } from './types'

const current: PitCheckContext = { part: 'pit', date: '2026-12-09', answers: {} }
const newPit = { 'ea-pit-kind': 'new' }
const annual = 'ea-peak-annual-tonnes'
const short = 'ea-under-four-tonnes'
const expansion = {
  'ea-pit-kind': 'modification',
  'ea-permitted-ha': '100',
  'ea-new-disturbance-ha': '35',
}

function check(id: string, answers: PitCheckContext['answers'], extra: Partial<PitCheckContext> = {}) {
  const found = environmentChecks({ ...current, ...extra, answers }).find((c) => c.id === id)
  if (!found) throw new Error('Missing check ' + id)
  return found
}
function capacity(answers: PitCheckContext['answers'], extra?: Partial<PitCheckContext>) {
  return check('pit-ea-capacity', answers, extra)
}
function streams(status: ReadStatus, insideM: number, nearM: number): GroundRead {
  return {
    block: 'test-road',
    schedule: 'case',
    shape: 'road',
    footprint: 'test',
    readOn: current.date,
    footprintHa: 1,
    catalogue: '1',
    instruments: [],
    context: [{ layer: 'fwa-streams', status, features: [], coveredHa: 0, near: { metres: 50, insideM, nearM } }],
  }
}

describe('whole-pit environmental assessment screening', () => {
  it('requires a project category and avoids applying a sand-and-gravel threshold to another project or date', () => {
    expect(capacity({}).status).toBe('unknown')
    expect(capacity({ 'ea-pit-kind': 'other', [annual]: '500000' }).status).toBe('unknown')
    expect(capacity({ ...newPit, [annual]: '500000' }, { date: '2019-12-15' }).status).toBe('unknown')
    expect(capacity({ ...newPit, [annual]: '500000' }, { date: '2019-12-16' }).status).toBe('review')
    expect(environmentChecks({ ...current, part: 'access', answers: newPit }).map((c) => c.id)).not.toContain(
      'pit-ea-capacity',
    )
  })
  it('applies the new-project notice test only after its separate commencement', () => {
    const quantities = { ...newPit, [annual]: '425000', [short]: '849999' }
    expect(capacity(quantities, { date: '2020-03-31' })).toMatchObject({
      status: 'not-triggered',
      detail: expect.stringContaining('took effect on April 1'),
    })
    expect(capacity(quantities, { date: '2020-04-01' })).toMatchObject({
      status: 'review',
      detail: expect.stringContaining('notification test'),
    })
  })
  it.each<[Record<string, string>, string]>([
    [{ [annual]: '500000' }, 'Table 6 production criterion'],
    [{ [short]: '1000000' }, 'Table 6 production criterion'],
    [{ [annual]: '425000', [short]: '849999' }, 'notification test'],
    [{ [annual]: '424999', [short]: '850000' }, 'notification test'],
    [{ [annual]: '499999', [short]: '999999' }, 'notification test'],
  ])('screens when either independently sufficient capacity is known (%j)', (figures, trigger) => {
    const result = capacity({ ...newPit, ...figures })
    expect(result.status).toBe('review')
    expect(result.detail).toContain(trigger)
  })
  it('uses the whole production schedule and both windows before ruling out the quantity trigger', () => {
    expect(capacity({ ...newPit, [annual]: '424999.99' }).status).toBe('unknown')
    expect(capacity({ ...newPit, [short]: '849999.99' }).status).toBe('unknown')
    const result = capacity({ ...newPit, [annual]: '424999.99', [short]: '849999.99' })
    expect(result.status).toBe('not-triggered')
    expect(result.detail).toContain('designation')
    expect(result.inputs?.find((q) => q.id === short)?.label).toContain('any period shorter than four years')
  })
  it.each(['', ' ', '-1', 'Infinity', '1e9999', '500000 tonnes', '0xFFFFF'])(
    'treats invalid %j as unanswered',
    (input) => {
      expect(capacity({ ...newPit, [annual]: input, [short]: '0' }).status).toBe('unknown')
    },
  )
  it('requests reconciliation when short-period totals contradict the operating-year maximum', () => {
    expect(capacity({ ...newPit, [annual]: '500000', [short]: '20' })).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('Reconcile'),
    })
  })
  it('requires the existing or modified facility capacity plus 35% additional disturbance for threshold F', () => {
    expect(capacity({ ...expansion, [short]: '1000000' }).detail).toContain('meet both limbs')
    const fraction = { ...expansion, [annual]: '500000', 'ea-permitted-ha': '0.17' }
    expect(capacity({ ...fraction, 'ea-new-disturbance-ha': '0.0595' }).status).toBe('review')
    expect(capacity({ ...fraction, 'ea-new-disturbance-ha': '0.05949' }).status).toBe('not-triggered')
    expect(capacity({ ...expansion, [annual]: '500000', 'ea-new-disturbance-ha': '34.999' }).status).toBe(
      'not-triggered',
    )
    expect(capacity({ ...expansion, [annual]: '500000', 'ea-permitted-ha': '0' }).status).toBe('unknown')
    expect(capacity({ ...expansion, [annual]: '500000', 'ea-new-disturbance-ha': '' }).status).toBe('unknown')
    expect(capacity({ ...expansion, [annual]: '425000', [short]: '850000' }).status).toBe('not-triggered')
  })
})

describe('whole-project clearance thresholds', () => {
  it.each([
    ['ea-corridor-km', '60', 's. 4 effects threshold'],
    ['ea-clearing-ha', '600', 's. 4 effects threshold'],
    ['ea-corridor-km', '40', 'new-project notification'],
    ['ea-clearing-ha', '450', 'new-project notification'],
  ])('screens %s at %s independently', (field, quantity, basis) => {
    expect(check('ea-project-clearing', { ...newPit, [field]: quantity })).toMatchObject({
      status: 'review',
      detail: expect.stringContaining(basis),
    })
  })
  it('uses the two whole-project measures rather than the clipped length or area of the road footprint', () => {
    expect(check('ea-project-clearing', { ...newPit, 'ea-corridor-km': '39.9' }).status).toBe('unknown')
    expect(
      check('ea-project-clearing', { ...newPit, 'ea-corridor-km': '39.9', 'ea-clearing-ha': '449.9' }).status,
    ).toBe('not-triggered')
    expect(environmentChecks({ ...current, part: 'access' }).map((c) => c.id)).not.toContain('ea-project-clearing')
  })
  it('applies s. 4 to changes and restricts s. 5(1)(f) to new projects from April 1, 2020', () => {
    const withinNotice = { 'ea-corridor-km': '45', 'ea-clearing-ha': '0' }
    expect(check('ea-project-clearing', { ...expansion, ...withinNotice }).status).toBe('not-triggered')
    expect(check('ea-project-clearing', { ...expansion, 'ea-clearing-ha': '600' }).status).toBe('review')
    expect(check('ea-project-clearing', { ...newPit, ...withinNotice }, { date: '2020-03-31' }).status).toBe(
      'not-triggered',
    )
    expect(check('ea-project-clearing', { ...newPit, ...withinNotice }, { date: '2020-04-01' }).status).toBe('review')
    expect(check('ea-project-clearing', { ...newPit, 'ea-corridor-km': '60' }, { date: '2019-12-15' }).status).toBe(
      'unknown',
    )
  })
})

describe('environmental evidence for each footprint', () => {
  it.each(['pit', 'access'] as const)('keeps environmental questions open on %s with an empty map result', (part) => {
    const results = environmentChecks({ ...current, part, read: streams('read', 0, 0) })
    expect(results.every((c) => c.status === 'unknown')).toBe(true)
    expect(results.find((c) => c.id === 'stream-works')?.detail).toContain('Field channels may still be present')
    expect(results.every((c) => c.record?.request && c.sources.length > 0)).toBe(true)
  })
  it('distinguishes an intersecting stream from a stream nearby, and reconciles field and map evidence', () => {
    const near = check('stream-works', {}, { read: streams('read', 0, 45) })
    expect(near).toMatchObject({ status: 'unknown', detail: expect.stringContaining('within the 50 m search margin') })
    const inside = check('stream-works', { 'stream-change': 'no' }, { read: streams('read', 3, 45) })
    expect(inside).toMatchObject({ status: 'review', detail: expect.stringContaining('reconcile this overlap') })
    expect(check('stream-works', { 'stream-change': 'yes' }, { read: streams('read', 0, 0) }).status).toBe('review')
  })
  it('retains evidence of an intersection from partial results and flags missing or failed searches', () => {
    expect(check('stream-works', {}, { read: streams('truncated', 4, 40) })).toMatchObject({
      status: 'review',
      detail: expect.stringContaining('partial results'),
    })
    for (const read of [undefined, streams('failed', 0, 0)]) {
      expect(check('stream-works', {}, { read })).toMatchObject({
        status: 'unknown',
        detail: expect.stringContaining('incomplete'),
      })
    }
  })
  it('keeps downstream fish effects separate when field review rules out changes in or about a stream', () => {
    const answers = { 'stream-change': 'no' }
    expect(check('stream-works', answers, { read: streams('read', 0, 0) }).status).toBe('not-triggered')
    expect(check('fish-effects', answers, { read: streams('read', 0, 0) }).status).toBe('unknown')
  })
  it.each([
    ['surface-groundwater', 'divert-water'],
    ['waste-discharge', 'proposed-discharge'],
    ['heritage-sites', 'heritage-impact'],
    ['fish-effects', 'fish-effects'],
  ])('takes %s from site and project evidence and retains the supporting record request', (id, field) => {
    expect(check(id, {}).status).toBe('unknown')
    expect(check(id, { [field]: 'yes' }).status).toBe('review')
    expect(check(id, { [field]: 'no' })).toMatchObject({
      status: 'not-triggered',
      record: { request: expect.any(String) },
    })
    expect(check(id, { [field]: 'unrecognized' }).status).toBe('unknown')
  })
})
