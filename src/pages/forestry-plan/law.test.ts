import { describe, expect, it } from 'vitest'
import { defaults } from '@/lib/legal/library'
import { samplePlan } from '../block-planning/plan'
import { lawLines } from './law'

describe('the law summary of a block', () => {
  const plan = samplePlan()
  const lines = lawLines(plan, defaults, plan.blocks[0].id)
  it('starts open, names what is missing and never says a block complies', () => {
    expect(lines.map((l) => l.id)).toEqual(['block', 'crossings', 'fsp', 'landscape', 'ground', 'records'])
    expect(lines.find((l) => l.id === 'fsp')).toMatchObject({ standing: 'Not identified', tone: 'open' })
    expect(lines.find((l) => l.id === 'block')?.standing).toMatch(/^Not started · \d+ questions$/)
    expect(JSON.stringify(lines)).not.toMatch(/compl(y|ies|iant)|\bmet\b|approved/i)
  })
  it('has nothing to say about a block the plan does not hold', () => {
    expect(lawLines(plan, defaults, 'gone')).toEqual([])
  })
})
