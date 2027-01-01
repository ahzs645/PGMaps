import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack } from '../../../../packages/legal-rules/src/contract'
import { dateGaps, dateGapText, lawAssumptions } from './questions'

// An invented withdrawal of the order the first old growth rule rests on, by the rule's own id.
vi.mock('../../../../packages/legal-rules/catalogue/assumed-current.json', async (original) => {
  const { default: decisions } = await original<{ default: object }>()
  const { readFileSync: read } = await import('node:fs')
  const pack = JSON.parse(read('packages/legal-rules/packs/bc-omineca-old-growth.json', 'utf8'))
  const withdrawn = [
    {
      release: `${pack.id}@${pack.version}`,
      law: 'Test order',
      part: 'the whole order',
      on: '2027-02-01',
      rules: [pack.rules[0].id],
      basis: 'Invented.',
    },
  ]
  return { default: { ...decisions, withdrawn } }
})

const old = parsePack(JSON.parse(readFileSync('packages/legal-rules/packs/bc-omineca-old-growth.json', 'utf8')))
const unassessed = (date: string) =>
  assess(date, [old], [])
    .releases[0].findings.filter((f) => f.status === 'outside_source_window')
    .map((f) => f.rule)

describe('a part of the law repealed or withdrawn', () => {
  it('stops only the rules resting on it, from that day', () => {
    expect(unassessed('2027-01-31')).toEqual([])
    expect(unassessed('2027-02-01')).toEqual([old.rules[0].id])
    expect(dateGaps('2027-01-31', [])).toEqual([])
  })
  it('says which part ended, and still states the assumption for the rest', () => {
    const { releases } = assess('2027-03-01', [old], [])
    const [gap] = dateGaps('2027-03-01', releases)
    expect(gap).toMatchObject({ side: 'ended', rules: 1 })
    expect(dateGapText(gap)).toContain('Test order, the whole order, repealed or withdrawn 2027-02-01. The 1 rule')
    expect(lawAssumptions('2027-03-01', [old])).toHaveLength(1)
  })
})
