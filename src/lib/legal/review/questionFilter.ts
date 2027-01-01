/**
 * The filter over *To do*'s questions (`ReviewWorklist.tsx`): which questions a typed text keeps in
 * view. View only: it never changes the worklist, its counts, `shownQuestions` or which question
 * stays in place after an answer; it only says which of the rows already listed are shown.
 *
 * A question matches when its text holds the typed text, case ignored, its ends trimmed and every
 * run of white space read as one space. Its text is the question as shown (the plain wording,
 * `questionWording.ts`), the release's own wording, the fact's id, the rules it decides (id, title,
 * provision) and the instruments those rules and the question belong to.
 *
 * DOM- and network-free.
 */
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import { plainQuestion } from './questionWording'
import type { Question } from './questions'
import type { DecidedRule } from './worklist'

/** Shown only when there are more questions than this. */
export const QUESTION_FILTER_FROM = 5

const fold = (text: string) => text.replace(/\s+/g, ' ').trim().toLocaleLowerCase()

/** The typed text as it is matched: '' when it holds nothing to match. */
export const filterQuery = (typed: string) => fold(typed)

/** The rules a question reads, by id, as `DecidedRule`s of its own release: for a question already answered. */
export const rulesOf = (pack: Pack, ids: readonly string[]): DecidedRule[] =>
  ids.map((id) => {
    const rule = pack.rules.find((r) => r.id === id)
    return { pack, rule: id, title: rule?.title ?? id, provision: rule?.provision ?? '' }
  })

/** Everything a question is matched on, folded: one line per part. */
export function questionSearchText(
  pack: Pick<Pack, 'id' | 'title'>,
  question: Pick<Question, 'fact'>,
  decides: readonly Pick<DecidedRule, 'rule' | 'title' | 'provision' | 'pack'>[],
): string {
  const { fact } = question
  const parts = [
    plainQuestion(pack.id, fact.id) ?? '',
    fact.label,
    fact.id,
    pack.title,
    ...decides.flatMap((r) => [r.rule, r.title, r.provision, r.pack.title]),
  ]
  return parts.map(fold).join('\n')
}

/** Whether a question's text (`questionSearchText`) holds the query (`filterQuery`); an empty query keeps every question. */
export const matchesQuery = (query: string, text: string) => !query || text.includes(query)
