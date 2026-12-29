/**
 * Answers that follow from another answer in the same review
 * (`packages/legal-rules/catalogue/follow-on-answers.json`): a block harvested under a timber sale
 * licence is not under a minor tenure, so the FPPR's question about one need not be asked. The
 * review evaluates such a question on the value that follows, shows it as following, and names the
 * answer it follows from.
 *
 * Nothing here is written into the reviewer's own answers. An answer the reviewer gave always wins
 * (where the two differ it is reported, `atOdds`), a measured fact is never touched, and taking the
 * first answer back takes what followed back with it. DOM- and network-free.
 */
import { z } from 'zod'
import record from '../../../../packages/legal-rules/catalogue/follow-on-answers.json'
import {
  releaseKey,
  splitFactRef,
  type Fact,
  type FactSet,
  type Pack,
  type Scalar,
} from '../../../../packages/legal-rules/src/contract'
import { briefQuestion } from './questionWording'
import { formatValue } from './wording'

const factRef = z.string().regex(/^[^:]+:[^:]+$/)
const value = z.union([z.string(), z.number(), z.boolean()])
const entrySchema = z.strictObject({
  id: z.string().min(1),
  /** Every condition must be met: the fact is answered with one of these values. */
  when: z.array(z.strictObject({ fact: factRef, in: z.array(value).min(1) })).min(1),
  then: z.array(z.strictObject({ fact: factRef, value })).min(1),
  /** Why it follows, from the law's own text. */
  why: z.string().min(40),
})
const fileSchema = z.strictObject({
  format: z.literal('pgmaps-follow-on-answers/v1'),
  about: z.string(),
  entries: z.array(entrySchema),
})
export type FollowOnEntry = z.infer<typeof entrySchema>
export const FOLLOW_ON_ENTRIES: readonly FollowOnEntry[] = fileSchema.parse(record).entries

export interface SourceAnswer {
  pack: Pack
  fact: Fact
  value: Scalar
}

/** A question answered by another answer. */
export interface FollowOn extends SourceAnswer {
  /** The answers it follows from. */
  because: SourceAnswer[]
  why: string
}

export interface FollowOns {
  /** Questions the reviewer has not answered, each with the value that follows. */
  follows: FollowOn[]
  /** Questions the reviewer answered otherwise than another answer implies. The reviewer's answer stands. */
  atOdds: (FollowOn & { given: Scalar })[]
}

const accepts = (fact: Fact, v: Scalar) =>
  fact.type === 'choice' ? !!fact.choices?.includes(String(v)) : fact.type === 'boolean' && typeof v === 'boolean'

/**
 * What follows from the answers in `sets`, one set a release in `packs`. A value that follows can
 * lead to another. `measured` names the facts a tool's calculation fills, which never follow.
 */
export function followOns(
  packs: readonly Pack[],
  sets: readonly FactSet[],
  measured: (pack: Pack, fact: string) => boolean = () => false,
  entries: readonly FollowOnEntry[] = FOLLOW_ON_ENTRIES,
): FollowOns {
  const byId = new Map(packs.map((p) => [p.id, p]))
  const given = new Map<string, Scalar>()
  for (const p of packs) {
    const set = sets.find((s) => s.pack === p.id && s.version === p.version)
    for (const f of set?.facts ?? []) if (f.value !== null) given.set(`${p.id}:${f.id}`, f.value)
  }
  const find = (ref: string) => {
    const { pack: id, fact: factId } = splitFactRef(ref)
    const pack = byId.get(id)
    const fact = pack?.facts.find((f) => f.id === factId)
    return pack && fact ? { pack, fact } : undefined
  }
  // Two answers that would settle a question differently settle nothing: it goes back to the reviewer.
  const disputed = new Set<string>()
  for (;;) {
    const answers = new Map(given)
    const follows = new Map<string, FollowOn>()
    const atOdds = new Map<string, FollowOn & { given: Scalar }>()
    const disputes = disputed.size
    // Each pass can only add answers, so it ends.
    for (let grew = true; grew; ) {
      grew = false
      for (const entry of entries) {
        if (!entry.when.every((c) => answers.has(c.fact) && c.in.includes(answers.get(c.fact)!))) continue
        const because = entry.when.flatMap((c) => {
          const at = find(c.fact)
          return at ? [{ ...at, value: answers.get(c.fact)! }] : []
        })
        for (const { fact: ref, value: v } of entry.then) {
          const at = find(ref)
          if (!at || disputed.has(ref) || measured(at.pack, at.fact.id) || !accepts(at.fact, v)) continue
          const next = { ...at, value: v, because, why: entry.why }
          const own = given.get(ref)
          if (own !== undefined) {
            if (own !== v && !atOdds.has(ref)) atOdds.set(ref, { ...next, given: own })
          } else if (!answers.has(ref)) {
            answers.set(ref, v)
            follows.set(ref, next)
            grew = true
          } else if (answers.get(ref) !== v) disputed.add(ref)
        }
      }
    }
    if (disputed.size === disputes) return { follows: [...follows.values()], atOdds: [...atOdds.values()] }
  }
}

/** The answers something follows from, in words: the question, then the answer given. */
export const becauseText = (f: Pick<FollowOn, 'because'>) =>
  f.because.map((s) => `${briefQuestion(s.pack.id, s.fact)} ${formatValue(s.fact, s.value)}`).join('; ')

/** `sets` with what follows added, each value's evidence naming the answers it follows from. */
export const withFollowOns = (sets: readonly FactSet[], follows: readonly FollowOn[]): FactSet[] =>
  sets.map((set) => {
    const mine = follows.filter((f) => releaseKey(f.pack) === `${set.pack}@${set.version}`)
    if (!mine.length) return set
    const ids = new Set(mine.map((f) => f.fact.id))
    return {
      ...set,
      facts: [
        ...set.facts.filter((f) => !ids.has(f.id)),
        ...mine.map((f) => ({
          id: f.fact.id,
          value: f.value,
          evidence: `Follows from another answer in this review. ${becauseText(f)}. ${f.why}`,
        })),
      ],
    }
  })
