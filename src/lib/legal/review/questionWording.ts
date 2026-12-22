/**
 * The plain question for a fact its release words as a label or a statement
 * (`packages/legal-rules/catalogue/question-wording.json`). Display only: the release's own wording
 * is shown beside it, and nothing here reaches a rule, an answer or the carry-over between releases.
 *
 * DOM- and network-free.
 */
import wording from '../../../../packages/legal-rules/catalogue/question-wording.json'

export interface QuestionWording {
  instrument: string
  fact: string
  ask: string
}

export const QUESTION_WORDING: readonly QuestionWording[] = wording.entries

const BY_KEY = new Map(QUESTION_WORDING.map((w) => [`${w.instrument}#${w.fact}`, w.ask]))

/** The plain question for a fact, when its release words it otherwise. */
export const plainQuestion = (instrument: string, fact: string): string | undefined =>
  BY_KEY.get(`${instrument}#${fact}`)

/** Whether a release's wording reads as a question already (it has a question mark). */
export const asksAlready = (label: string) => label.includes('?')

/** A fact as a line of answers given shows it: the plain question, else the release's wording with a colon. */
export const askedAs = (instrument: string, fact: { id: string; label: string }) => {
  const shown = plainQuestion(instrument, fact.id) ?? fact.label
  return asksAlready(shown) ? shown : `${shown}:`
}

/** A bracketed citation, "(FRPA §2.35(1))": the full wording keeps it. */
const CITATION = /\s*\((?:[^()]|\([^()]*\))*§(?:[^()]|\([^()]*\))*\)/g

/** A fact's question alone, up to its question mark and without citations, for a chart or a line naming an answer. */
export const briefQuestion = (instrument: string, fact: { id: string; label: string }) =>
  splitQuestion((plainQuestion(instrument, fact.id) ?? fact.label).replace(CITATION, '')).ask

/** A question's label split at its first question mark: what is asked, then what explains it. */
export function splitQuestion(label: string): { ask: string; note: string } {
  const at = label.indexOf('? ')
  if (at < 0 || at > 160) return { ask: label, note: '' }
  return { ask: label.slice(0, at + 1), note: label.slice(at + 2).trim() }
}
