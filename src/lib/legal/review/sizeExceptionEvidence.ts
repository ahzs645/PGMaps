import type { ExceptionSignal } from './reviewCase'

/** The tenure flag corroborates salvage only. It never selects a claim or supplies a fact. */
export function sizeEvidence(signal: ExceptionSignal, options: readonly { id: string }[]): ExceptionSignal {
  if (
    signal.pack !== 'bc.fppr' ||
    signal.exception !== 'salvage-or-natural' ||
    !options.some((x) => x.id === 'salvage')
  )
    return signal
  return { ...signal, exception: 'salvage', evidenceOnly: true }
}

// The older FPPR releases combine two different §64(2) pathways in one conditionless claim.
export const isCombinedSizeException = (rule: string, exception: string) =>
  (rule === 'limit-40' || rule === 'limit-60') && exception === 'salvage-or-natural'

export const MANUAL_SIZE_EXCEPTION_LABEL = 'Claim recorded; check conditions'

export const SIZE_EXCEPTION_CAUTION =
  'A salvage flag is not enough. Verify a qualifying salvage or sanitation purpose, or a design matching natural disturbance in structure and in spatial and temporal distribution. In either case, verify the post-harvest structure to the extent practicable. This release does not test those conditions.'

export const canUseExceptionSignal = (rule: string, exception: string, selected?: string) =>
  (!isCombinedSizeException(rule, exception) && exception !== 'salvage') || selected === exception
