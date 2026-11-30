/**
 * Answers that carry between releases whose questions are worded differently
 * (`packages/legal-rules/catalogue/equivalent-answers.json`). An answer carries between two releases
 * of one instrument when the question is asked the same way (`sameQuestion`), or when an entry lists
 * the fact, the release it was given under, the release it moves to and, where only some answers keep
 * their meaning, those answers. An entry is a reviewed statement that the meaning did not change,
 * with its reason; a question whose meaning changed is never listed and is asked again.
 * DOM- and network-free.
 */
import { z } from 'zod'
import record from '../../../../packages/legal-rules/catalogue/equivalent-answers.json'
import type { Fact, Pack, Scalar } from '../../../../packages/legal-rules/src/contract'

const entrySchema = z.strictObject({
  /** `<instrument>:<fact id>`. */
  fact: z.string().regex(/^[^:]+:[^:]+$/),
  from: z.array(z.string().min(1)).min(1),
  to: z.array(z.string().min(1)).min(1),
  /** The answers that keep their meaning; every answer when absent. */
  values: z
    .array(z.union([z.string(), z.number(), z.boolean()]))
    .min(1)
    .optional(),
  why: z.string().min(40),
})
const fileSchema = z.strictObject({
  format: z.literal('pgmaps-equivalent-answers/v1'),
  about: z.string(),
  entries: z.array(entrySchema),
})
export type EquivalentAnswers = z.infer<typeof fileSchema>
export type EquivalentAnswer = EquivalentAnswers['entries'][number]

export const parseEquivalentAnswers = (raw: unknown): EquivalentAnswers => fileSchema.parse(raw)
export const EQUIVALENT_ANSWERS = parseEquivalentAnswers(record)

/** Whether two releases ask a fact the same way, word for word, so every answer to one answers the other. */
export const sameQuestion = (a: Fact, b: Fact) =>
  a.label === b.label &&
  a.sameAs === b.sameAs &&
  a.type === b.type &&
  a.unit === b.unit &&
  a.min === b.min &&
  a.max === b.max &&
  JSON.stringify(a.choices ?? null) === JSON.stringify(b.choices ?? null)

const listed = (
  from: Pick<Pack, 'id' | 'version'>,
  to: Pick<Pack, 'id' | 'version'>,
  fact: string,
  list: EquivalentAnswers,
) =>
  list.entries.filter(
    (e) =>
      e.fact === `${from.id}:${fact}` &&
      from.id === to.id &&
      e.from.includes(from.version) &&
      e.to.includes(to.version),
  )

/**
 * Whether the answer `value` to `fact` under `from` answers it under `to`: asked the same way, or an
 * entry covers the pair and the answer. The target must still accept the value (`accepts`, checked by
 * the caller).
 */
export function answerCarries(
  from: Pack,
  to: Pack,
  fact: string,
  value: Scalar | null,
  list: EquivalentAnswers = EQUIVALENT_ANSWERS,
): boolean {
  const was = from.facts.find((f) => f.id === fact)
  const now = to.facts.find((f) => f.id === fact)
  if (!was || !now) return false
  if (sameQuestion(was, now)) return true
  if (was.type !== now.type) return false
  return listed(from, to, fact, list).some((e) => !e.values || (value !== null && e.values.includes(value)))
}

/**
 * Whether every answer to `fact` keeps its meaning from `from` to `to`, which is what a claim needs:
 * its rule's predicates are read the same way only when the whole question is.
 */
export function askedAlike(from: Pack, to: Pack, fact: string, list: EquivalentAnswers = EQUIVALENT_ANSWERS): boolean {
  const was = from.facts.find((f) => f.id === fact)
  const now = to.facts.find((f) => f.id === fact)
  if (!was || !now) return false
  return sameQuestion(was, now) || (was.type === now.type && listed(from, to, fact, list).some((e) => !e.values))
}
