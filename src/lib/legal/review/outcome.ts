/**
 * Where a review stands, in one line, and what to do next: read from the worklist's counts
 * (`worklist.ts`) and nothing else, so the review, the map's legend and the printed summary say the
 * same. A standing, never a verdict: a finished review with nothing raised approves nothing, and one
 * with rules raised does not say the case fails.
 *
 * DOM- and network-free.
 */
import type { Worklist } from './worklist'

export type OutcomeKind =
  /** Questions are still open: the review is not finished. */
  | 'unanswered'
  /** Every question answered, and rules are raised to check. */
  | 'toCheck'
  /** Every question answered and nothing raised, but some rules could not be assessed on the date. */
  | 'notAssessed'
  /** Every question answered, nothing raised, every rule assessed. */
  | 'clear'

export interface ReviewOutcome {
  kind: OutcomeKind
  /** Whether every question that decides a rule holds an answer. */
  finished: boolean
  headline: string
  /** What to do next, in order. */
  next: string[]
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function reviewOutcome(list: Pick<Worklist, 'counts'>, date: string): ReviewOutcome {
  const { raised, applies, questions, openRules, notAssessed, exception } = list.counts
  const notAssessedStep = notAssessed
    ? [
        `${plural(notAssessed, 'rule belongs', 'rules belong')} to releases that do not cover ${date}: review them from the texts in force on that date. Not assessed is not the same as not applying.`,
      ]
    : []
  const appliesStep = applies
    ? [
        `${plural(applies, 'law or objective applies', 'laws and objectives apply')} on these answers: the case is reviewed under them.`,
      ]
    : []
  if (questions || openRules) {
    const waiting = questions
      ? `Answer the ${plural(questions, 'question')} left; ${plural(openRules, 'rule waits', 'rules wait')} on them.`
      : `${plural(openRules, 'rule waits', 'rules wait')} on a figure another tool measures.`
    return {
      kind: 'unanswered',
      finished: false,
      headline: questions
        ? `Not finished: ${plural(questions, 'question')} to answer${raised ? `, ${raised} raised so far` : ''}`
        : `Not finished: ${plural(openRules, 'rule waits', 'rules wait')} on a measurement`,
      next: [
        waiting,
        ...(raised ? [`Read the ${plural(raised, 'rule')} raised so far; an answer can raise more.`] : []),
        ...notAssessedStep,
      ],
    }
  }
  if (raised)
    return {
      kind: 'toCheck',
      finished: true,
      headline: `Finished: ${plural(raised, 'rule')} to check`,
      next: [
        `Act on what each raised rule asks: an approval to obtain, a document to submit, a design to change or a figure to check.`,
        ...(exception
          ? [
              `${plural(exception, 'raised rule relies', 'raised rules rely')} on an exception: it stays your claim until the decision-maker it names accepts it.`,
            ]
          : []),
        ...appliesStep,
        ...notAssessedStep,
        'Keep the answers and the evidence each rests on with the case.',
      ],
    }
  if (notAssessed)
    return {
      kind: 'notAssessed',
      finished: true,
      headline: `Finished on the rules assessed: ${plural(notAssessed, 'rule')} not assessed on ${date}`,
      next: [...notAssessedStep, ...appliesStep, 'Nothing is raised among the rules assessed.'],
    }
  return {
    kind: 'clear',
    finished: true,
    headline: 'Finished: nothing raised to check',
    next: [
      ...appliesStep,
      'Keep the answers and the evidence each rests on with the case. The review is advisory: it approves nothing and decides no exception.',
    ],
  }
}
