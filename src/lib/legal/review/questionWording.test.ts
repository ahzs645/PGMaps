import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { asksAlready, plainQuestion, QUESTION_WORDING } from './questionWording'
import { newReviewCase, REVIEW_SCOPES } from './scopes'

describe('plain question wording', () => {
  it('gives every fact a scope asks as a statement a plain question', () => {
    const missing: string[] = []
    for (const scope of Object.keys(REVIEW_SCOPES) as (keyof typeof REVIEW_SCOPES)[]) {
      const review = newReviewCase(scope, '2026-11-27', defaults)
      for (const pack of defaults.filter((p) => review.selected.includes(releaseKey(p))))
        for (const fact of pack.facts)
          if (!asksAlready(fact.label) && !plainQuestion(pack.id, fact.id)) missing.push(`${pack.id}#${fact.id}`)
    }
    expect(missing).toEqual([])
  })

  it('words only facts the library holds, each as one short question', () => {
    const keys = new Set<string>()
    for (const w of QUESTION_WORDING) {
      const key = `${w.instrument}#${w.fact}`
      expect(keys.has(key), key).toBe(false)
      keys.add(key)
      expect(
        defaults.some((p) => p.id === w.instrument && p.facts.some((f) => f.id === w.fact)),
        key,
      ).toBe(true)
      expect(w.ask.endsWith('?'), key).toBe(true)
      expect(w.ask.length, key).toBeLessThanOrEqual(160)
      expect(w.ask.indexOf('?'), key).toBe(w.ask.length - 1)
    }
  })
})
