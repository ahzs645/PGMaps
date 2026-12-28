/**
 * Which raised rules are notices that a law or objective reaches the case, rather than something to
 * check (`packages/legal-rules/catalogue/rule-roles.json`). The evaluator's findings are unchanged:
 * a notice is still `review_required`, and only the review's lists and counts sort it apart.
 *
 * DOM- and network-free.
 */
import roles from '../../../../packages/legal-rules/catalogue/rule-roles.json'

export interface AppliesNotice {
  instrument: string
  rule: string
  /** Why the rule is a notice and where its checks are. */
  why: string
}

export const APPLIES_NOTICES: readonly AppliesNotice[] = roles.applies

const BY_KEY = new Map(APPLIES_NOTICES.map((n) => [`${n.instrument}#${n.rule}`, n]))

/** The notice a rule is, when it is one: its finding names a law that applies and asks no check of its own. */
export const appliesNotice = (instrument: string, rule: string): AppliesNotice | undefined =>
  BY_KEY.get(`${instrument}#${rule}`)
