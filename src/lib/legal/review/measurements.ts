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
import type { Pack, Scalar } from '../../../../packages/legal-rules/src/contract'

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
