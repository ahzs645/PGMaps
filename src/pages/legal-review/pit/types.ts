import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { PitPart } from '../gravelPit'

/** All answers belong to one footprint, assessment date and case. Missing keys are unanswered. */
export interface PitCheckContext {
  part: PitPart
  date: string
  answers: Readonly<Record<string, string>>
  /** Only supplied when the ground read serves this footprint and date. */
  read?: GroundRead
}

export type PitInput =
  | { id: string; label: string; type: 'choice'; options: readonly { value: string; label: string }[] }
  | { id: string; label: string; type: 'number'; unit: string }

export interface PitCheck {
  id: string
  title: string
  /** These are evidence screens. A recorded reference never grants authorization. */
  status: 'unknown' | 'review' | 'not-triggered'
  detail: string
  sources: readonly { label: string; url: string }[]
  inputs?: readonly PitInput[]
  /** Identical IDs refer to a single document request on a footprint. */
  record?: { id: string; request: string }
}

export const PIT_CHECK_LABELS: Record<PitCheck['status'], string> = {
  unknown: 'More evidence needed',
  review: 'Review indicated',
  'not-triggered': 'Trigger not met on supplied facts',
}

export const PIT_CHECK_VERSION = '1.0.0'
export const PIT_SOURCE_REVIEW_DATE = '2026-12-09'

export function pitSourceNote(date: string): string {
  return date === PIT_SOURCE_REVIEW_DATE
    ? `Sources checked ${PIT_SOURCE_REVIEW_DATE}. The checks flag records and decisions to verify.`
    : `Sources checked ${PIT_SOURCE_REVIEW_DATE}. Verify which provisions and approvals were in force on ${date} before relying on these screens.`
}

export function pitAnswerLabel(input: PitInput, value: string | undefined): string {
  if (!value) return 'Unanswered'
  if (input.type === 'number') return `${value} ${input.unit}`
  return input.options.find((option) => option.value === value)?.label ?? 'Unrecognized answer'
}

export function pitQuantity(value: string | undefined) {
  const text = value?.trim()
  if (!text || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return undefined
  const n = Number(text)
  return Number.isFinite(n) && n <= Number.MAX_SAFE_INTEGER ? n : undefined
}
