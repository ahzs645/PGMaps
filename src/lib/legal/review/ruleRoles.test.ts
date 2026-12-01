import { describe, expect, it } from 'vitest'
import { defaults } from '@/lib/legal/library'
import { APPLIES_NOTICES, appliesNotice } from './ruleRoles'

describe('the rules that only say a law applies', () => {
  it('names rules the library holds, each asking only for review', () => {
    for (const n of APPLIES_NOTICES) {
      const rules = defaults.filter((p) => p.id === n.instrument).flatMap((p) => p.rules.filter((r) => r.id === n.rule))
      expect(rules.length, `${n.instrument}#${n.rule}`).toBeGreaterThan(0)
      // A rule asking to submit, obtain an approval, implement or monitor is a check, never a notice.
      for (const r of rules)
        expect(
          r.actions.every((a) => a.kind === 'review'),
          `${n.instrument}#${n.rule}`,
        ).toBe(true)
      expect(n.why.length).toBeGreaterThan(20)
    }
  })

  it('is read by instrument and rule only', () => {
    expect(appliesNotice('bc.land-status', 'frpa-reach')).toBeDefined()
    expect(appliesNotice('bc.land-status', 'timber-mark')).toBeUndefined()
    expect(appliesNotice('bc.fppr', 'frpa-reach')).toBeUndefined()
  })
})
