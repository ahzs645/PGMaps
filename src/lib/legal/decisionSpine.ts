/**
 * A set of rules read as one line of questions, in the order the review asks them: each question
 * with the answer given and what the other answers are, the rules an answer raised, and the
 * question the line stops at, with where each of its answers would lead.
 *
 * The evaluator (`engine/evaluate.ts`) decides every finding. This walks the same conditions one
 * answer at a time, and a rule is `raised` here exactly when the evaluator raises it on the same
 * answers (`decisionSpine.test.ts` checks every stored release).
 *
 * What a map read suggests for unanswered questions (`suggested`) carries the line on past the
 * first of them, marked `ahead`: a suggestion never counts as an answer, and an answer given always
 * wins over it. DOM-free.
 */
import { operand, type Fact, type Pack, type Predicate, type Scalar } from '../../../packages/legal-rules/src/contract'
import { ruleReach } from './review/questions'

type Rule = Pack['rules'][number]
type Truth = boolean | null
type Known = ReadonlyMap<string, Scalar>

/** One answer to a question, or several that lead the same way. */
export interface SpineOption {
  /** "Yes", "More than 60 ha", "Part A or Part B". */
  label: string
  /** The values it covers, or for a number one value inside its range. */
  values: Scalar[]
}

export interface SpineLead extends SpineOption {
  /** The rules this answer alone would raise. */
  raises: Rule[]
  /** The question it would go on to; null where nothing here is left to ask. */
  next: Fact | null
  /** How many of the rules still open this answer would settle without raising them. */
  settles: number
}

export interface SpineStep {
  fact: Fact
  value: Scalar
  /** The answer taken, as its group of answers reads. */
  taken: SpineOption
  /** The answers not taken. */
  others: SpineOption[]
  /** The rules this answer raised. */
  raises: Rule[]
  /** A map read's suggestion, not an answer. */
  suggested: boolean
  /** Reached only by using a suggestion. */
  ahead: boolean
}

export interface Spine {
  steps: SpineStep[]
  /** The question the line stops at; null when the rules here are settled. */
  stop: { fact: Fact; ahead: boolean; leads: SpineLead[] } | null
  /** The rules raised by the answers given, in the order the line reaches them. */
  raised: Rule[]
  /** The rules the map's suggestions would raise beyond those. */
  wouldRaise: Rule[]
  /** Rules still waiting on an answer, on the answers given. */
  waiting: number
  /** Rules settled without being raised, on the answers given. */
  settled: number
}

function holds(actual: Scalar | undefined, p: Predicate, expected: Scalar | Scalar[]): Truth {
  if (actual === undefined) return null
  switch (p.op) {
    case 'eq':
      return actual === expected
    case 'ne':
      return actual !== expected
    case 'in':
      return Array.isArray(expected) && expected.includes(actual)
    case 'gt':
      return Number(actual) > Number(expected)
    case 'gte':
      return Number(actual) >= Number(expected)
    case 'lt':
      return Number(actual) < Number(expected)
    case 'lte':
      return Number(actual) <= Number(expected)
  }
}

/** The groups a stage could still be met by, each with the facts it lacks; or the stage's result. */
function stage(
  pack: Pack,
  groups: readonly (readonly Predicate[])[],
  known: Known,
): { result: Truth; open: string[][] } {
  const open: string[][] = []
  for (const group of groups) {
    const checks = group.map((p) => ({ fact: p.fact, result: holds(known.get(p.fact), p, operand(pack, p)) }))
    if (checks.some((c) => c.result === false)) continue
    const lacks = checks.filter((c) => c.result === null).map((c) => c.fact)
    if (!lacks.length) return { result: true, open: [] }
    open.push(lacks)
  }
  return { result: open.length ? null : false, open }
}

/** Where a rule stands: raised, settled, or the facts the stage it is at still lacks. */
function standing(pack: Pack, rule: Rule, known: Known): { result: Truth; open: string[][] } {
  const scope = rule.scope ? stage(pack, rule.scope, known) : { result: true, open: [] }
  return scope.result === true ? stage(pack, rule.when, known) : scope
}

const words = (v: Scalar) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v))

const conditionsOn = (rules: readonly Rule[], fact: string) =>
  rules.flatMap((r) => [...(r.scope ?? []), ...r.when].flat()).filter((p) => p.fact === fact)

/** A number question's answers, as the ranges its rules tell apart. */
function ranges(fact: Fact, bounds: number[], sign: (v: Scalar) => string): (SpineOption & { sign: string })[] {
  const at = [...new Set(bounds)].sort((a, b) => a - b)
  // Alternately the stretch below each bound and the bound itself, then the stretch above the last.
  const parts = at.flatMap((b, i) => [
    { bound: null as number | null, value: i ? (at[i - 1] + b) / 2 : b - 1, from: i ? at[i - 1] : null, to: b },
    { bound: b, value: b, from: b, to: b },
  ])
  parts.push({ bound: null, value: at[at.length - 1] + 1, from: at[at.length - 1], to: null as unknown as number })
  const inside = parts.filter(
    (p) =>
      (p.to ?? Infinity) > (fact.min ?? -Infinity) - (p.bound === null ? 0 : 1e-9) && p.value <= (fact.max ?? Infinity),
  )
  const unit = fact.unit ? ` ${fact.unit}` : ''
  const merged: { first: (typeof parts)[number]; last: (typeof parts)[number]; sign: string; value: number }[] = []
  for (const p of inside) {
    const s = sign(p.value)
    const before = merged.at(-1)
    if (before?.sign === s) before.last = p
    else merged.push({ first: p, last: p, sign: s, value: p.value })
  }
  return merged.map(({ first, last, sign: s, value }) => {
    const lower = first === inside[0] ? null : first
    const upper = last === inside.at(-1) ? null : last
    let label: string
    if (lower && upper)
      label =
        lower === upper && lower.bound !== null
          ? `Exactly ${lower.bound}${unit}`
          : `${lower.bound === null ? `More than ${lower.from}` : lower.from} ${upper.bound === null ? 'and less than' : 'to'} ${upper.to}${unit}`
    else if (lower) label = lower.bound === null ? `More than ${lower.from}${unit}` : `${lower.from}${unit} or more`
    else if (upper) label = upper.bound === null ? `Less than ${upper.to}${unit}` : `${upper.to}${unit} or less`
    else label = 'Any figure'
    return { label, values: [value], sign: s }
  })
}

/**
 * The answers a question can take, those that lead the same way together. Two answers lead the same
 * way when every condition the given rules put on the question reads them alike.
 */
function optionsOf(pack: Pack, fact: Fact, rules: readonly Rule[]) {
  const conditions = conditionsOn(rules, fact.id).map((p) => ({ p, expected: operand(pack, p) }))
  const sign = (v: Scalar) => conditions.map(({ p, expected }) => (holds(v, p, expected) ? '1' : '0')).join('')
  if (fact.type === 'number') {
    const bounds = conditions.flatMap((c) => (Array.isArray(c.expected) ? c.expected : [c.expected])).map(Number)
    return { sign, options: bounds.length ? ranges(fact, bounds, sign) : [] }
  }
  const values: Scalar[] =
    fact.type === 'boolean'
      ? [true, false]
      : fact.type === 'choice'
        ? fact.choices!
        : [...new Set(conditions.flatMap((c) => (Array.isArray(c.expected) ? c.expected : [c.expected])))]
  const groups = new Map<string, Scalar[]>()
  for (const v of values) groups.set(sign(v), [...(groups.get(sign(v)) ?? []), v])
  const options = [...groups].map(([s, vs]) => ({ label: vs.map(words).join(' or '), values: vs, sign: s }))
  if (fact.type === 'text' && !groups.has(sign('\0')))
    options.push({ label: 'Anything else', values: ['\0'], sign: sign('\0') })
  return { sign, options }
}

/** Whether a drawing says more than the rules' own words: at least three questions between them. */
export const worthDrawing = (pack: Pack, ruleIds: readonly string[]) =>
  new Set(
    pack.rules
      .filter((r) => ruleIds.includes(r.id))
      .flatMap((r) => [...(r.scope ?? []), ...r.when].flat())
      .map((p) => p.fact),
  ).size >= 3

/**
 * The line of questions for some of a pack's rules (all of them by default). `answers` maps a fact
 * id to its value, `null` or absent when unanswered.
 */
export function decisionSpine(
  pack: Pack,
  answers: Readonly<Record<string, Scalar | null>>,
  ruleIds: readonly string[] = pack.rules.map((r) => r.id),
  suggested: Readonly<Record<string, Scalar>> = {},
): Spine {
  const rules = pack.rules.filter((r) => ruleIds.includes(r.id))
  const facts = new Map(pack.facts.map((f, i) => [f.id, { fact: f, at: i }]))
  const reach = ruleReach(pack)
  const answered = (id: string) => answers[id] !== null && answers[id] !== undefined

  const read = (known: Known) => rules.map((rule) => ({ rule, ...standing(pack, rule, known) }))
  type Read = ReturnType<typeof read>

  /** The question to take next. One with a value in hand goes first; then as the review asks: the most rules, then pack order. */
  const pick = (now: Read, has: (id: string) => boolean): string | null => {
    const votes = new Map<string, number>()
    for (const { open } of now) {
      const mine = new Set<string>()
      for (const lacks of open) {
        const ready = lacks.filter(has)
        const from = ready.length ? ready : lacks
        mine.add(from.reduce((best, id) => (reach(id) > reach(best) ? id : best)))
      }
      for (const id of mine) votes.set(id, (votes.get(id) ?? 0) + 1)
    }
    return (
      [...votes].sort(
        ([a, n], [b, m]) => Number(has(b)) - Number(has(a)) || m - n || facts.get(a)!.at - facts.get(b)!.at,
      )[0]?.[0] ?? null
    )
  }
  const raisedOf = (now: Read) => now.filter((r) => r.result === true).map((r) => r.rule)
  const openOf = (now: Read) => now.filter((r) => r.result === null).map((r) => r.rule)

  const known = new Map<string, Scalar>()
  const steps: SpineStep[] = []
  let now = read(known)
  let ahead = false
  const raised = raisedOf(now)
  const wouldRaise: Rule[] = []
  let given = now
  for (;;) {
    let id = pick(now, answered)
    if (id !== null && !answered(id)) id = pick(now, (x) => answered(x) || x in suggested)
    if (id === null) break
    const value = answered(id) ? answers[id]! : suggested[id]
    if (value === undefined) break
    const isSuggested = !answered(id)
    ahead ||= isSuggested
    const { fact } = facts.get(id)!
    const { sign, options } = optionsOf(pack, fact, openOf(now))
    const mine = sign(value)
    const taken = options.find((o) => o.sign === mine) ?? { label: words(value), values: [value] }
    const before = new Set(raisedOf(now))
    known.set(id, value)
    now = read(known)
    const raises = raisedOf(now).filter((r) => !before.has(r))
    ;(ahead ? wouldRaise : raised).push(...raises)
    if (!ahead) given = now
    steps.push({
      fact,
      value,
      taken: { label: taken.label, values: taken.values },
      others: options.filter((o) => o !== taken).map((o) => ({ label: o.label, values: o.values })),
      raises,
      suggested: isSuggested,
      ahead,
    })
  }
  const stopAt = pick(now, () => false)
  let stop: Spine['stop'] = null
  if (stopAt !== null) {
    const { fact } = facts.get(stopAt)!
    const open = new Set(openOf(now))
    // Answers already given further on count once this one opens the way to them.
    const held = new Map(known)
    for (const [f, v] of Object.entries(answers)) if (v !== null) held.set(f, v)
    if (ahead) for (const [f, v] of Object.entries(suggested)) if (!held.has(f)) held.set(f, v)
    stop = {
      fact,
      ahead,
      leads: optionsOf(pack, fact, [...open]).options.map((o) => {
        const then = read(new Map(held).set(stopAt, o.values[0]))
        const next = pick(then, () => false)
        return {
          label: o.label,
          values: o.values,
          raises: raisedOf(then).filter((r) => open.has(r)),
          next: next === null ? null : facts.get(next)!.fact,
          settles: then.filter((r) => r.result === false && open.has(r.rule)).length,
        }
      }),
    }
  }
  return {
    steps,
    stop,
    raised,
    wouldRaise,
    waiting: openOf(given).length,
    settled: given.filter((r) => r.result === false).length,
  }
}
