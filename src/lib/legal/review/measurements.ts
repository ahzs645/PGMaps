/**
 * What a tool measures, handed to a legal review. A release declares which of its facts a
 * calculation answers (`spatialBindings`: fact, operation, output); a tool that runs that
 * calculation hands the review a `Measurement` for the output, and the review shows the fact as
 * measured, never asks it. The operations are described once, in
 * `packages/legal-rules/spatial/*.json`, and listed in `engine/spatialFacts.ts`: the installer
 * refuses a binding to an operation or output that is not there, or whose type or unit differs.
 *
 * A measurement the tool cannot stand behind (no run, a stale or provisional run, a missing input)
 * is `withheld`: its value is null, so the fact stays unknown and every rule waiting on it stays
 * open, with the reason as its evidence. Never hand a review a figure the tool would not print.
 *
 * To feed a new figure to the rules:
 * 1. describe the operation in `packages/legal-rules/spatial/<id>.json` (inputs, outputs with type
 *    and unit, method, when it is missing) and add it to `operations` in `engine/spatialFacts.ts`;
 * 2. bind it in a new release of the pack (`spatialBindings`), keeping the earlier release;
 * 3. in the tool, build the measurement with `measured` or `withheld` and pass it to the review.
 * DOM- and network-free.
 */
import { operations, spatialFacts, type Measurement } from '../../../../packages/legal-rules/engine/spatialFacts'
import { releaseKey, type FactSet, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { DEFAULT_ENTERED_IN } from './caseEdits'
import { followOns, withFollowOns } from './followOns'
import type { ReviewCase } from './reviewCase'

export type { Measurement }

/** One output of a described operation. */
export interface OperationOutput {
  operation: string
  output: string
  type: 'number' | 'boolean' | 'text' | 'choice'
  unit?: string
}

/** Every output the described operations publish. */
export function operationOutputs(): OperationOutput[] {
  return operations.flatMap((op) =>
    op.outputs.map((o) => ({
      operation: op.id,
      output: o.id,
      type: o.type as OperationOutput['type'],
      ...('unit' in o && o.unit ? { unit: o.unit } : {}),
    })),
  )
}

const outputOf = (operation: string, output: string) =>
  operationOutputs().find((o) => o.operation === operation && o.output === output)

/**
 * A measurement of `operation`'s `output`. Throws on an output no operation describes or a value of
 * the wrong type, so a tool cannot hand a review a figure the release would read differently.
 */
export function measured(operation: string, output: string, value: Scalar, evidence: string): Measurement {
  const described = outputOf(operation, output)
  if (!described) throw Error(`No operation describes ${operation} → ${output}.`)
  const type = typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text'
  if (
    described.type === 'number'
      ? type !== 'number'
      : described.type === 'boolean'
        ? type !== 'boolean'
        : type !== 'text'
  )
    throw Error(`${operation} → ${output} is a ${described.type}, not a ${type}.`)
  if (typeof value === 'number' && !Number.isFinite(value)) throw Error(`${operation} → ${output} is not finite.`)
  return { operation, output, value, evidence }
}

/** No figure for `operation`'s `output`, and why: the fact it answers stays unknown. */
export function withheld(operation: string, output: string, reason: string): Measurement {
  if (!outputOf(operation, output)) throw Error(`No operation describes ${operation} → ${output}.`)
  return { operation, output, value: null, evidence: reason }
}

/** The facts `pack` takes from measurements, and what each one was given (`spatialFacts`). */
export const measuredFacts = (pack: Pack, measurements: Measurement[]) => spatialFacts(pack, measurements)

/** The operation outputs `packs` bind, so a tool knows which figures a review will read from it. */
export function boundOutputs(
  packs: readonly Pack[],
): { pack: string; fact: string; operation: string; output: string }[] {
  return packs.flatMap((p) =>
    (p.spatialBindings ?? []).map((b) => ({ pack: p.id, fact: b.fact, operation: b.operation, output: b.output })),
  )
}

/**
 * The bindings of `pack` that this tool measures. `measures` lists the operations the tool runs;
 * a binding to any other operation is an ordinary question there, answered by the reviewer, so a
 * release can bind a figure one tool measures and still be reviewed in a tool that does not.
 * Absent, every binding is measured (the block planner's landscape review).
 */
export function boundHere(pack: Pack, measures?: readonly string[]) {
  return (pack.spatialBindings ?? []).filter((b) => !measures || measures.includes(b.operation))
}

/** The case's own answers, with every fact this tool measures replaced by its measurement (unknown where none was handed over). */
export function answeredInputs(
  packs: readonly Pack[],
  review: ReviewCase,
  measurements: Measurement[],
  { measures, enteredIn = DEFAULT_ENTERED_IN }: { measures?: readonly string[]; enteredIn?: string } = {},
): FactSet[] {
  return packs.map((p) => {
    const set: FactSet = review.sets[releaseKey(p)] ?? {
      format: 'pgmaps-legal-facts/v1',
      pack: p.id,
      version: p.version,
      source: `Entered in ${enteredIn}`,
      facts: [],
    }
    const here = boundHere(p, measures)
    const derived = spatialFacts({ ...p, spatialBindings: here }, measurements)
    const locked = new Set(derived.map((f) => f.id))
    return { ...set, facts: [...set.facts.filter((f) => !locked.has(f.id)), ...derived] }
  })
}

/**
 * What follows from the case's answers (`followOns.ts`). A fact this tool measures never follows: a
 * withheld measurement stays unknown.
 */
export const caseFollowOns = (packs: readonly Pack[], inputs: readonly FactSet[], measures?: readonly string[]) =>
  followOns(packs, inputs, (pack, fact) => boundHere(pack, measures).some((b) => b.fact === fact))

/**
 * Each release's facts as the evaluator reads them: the answers, the measurements, and what follows
 * from another answer in the case. Every evaluation of a case reads these, so a record says what the
 * review said.
 */
export function caseInputs(
  packs: readonly Pack[],
  review: ReviewCase,
  measurements: Measurement[],
  options: { measures?: readonly string[]; enteredIn?: string } = {},
): FactSet[] {
  const inputs = answeredInputs(packs, review, measurements, options)
  return withFollowOns(inputs, caseFollowOns(packs, inputs, options.measures).follows)
}
