import areas from '../../../../packages/legal-rules/catalogue/admin-areas.json' with { type: 'json' }
import type { Claim } from '../../../../packages/legal-rules/src/contract'

export const PROPONENTS = {
  'timber-sales-manager': 'BC Timber Sales / Timber Sales Manager',
  'timber-sale-holder': 'Timber Sale Licence holder',
  'crown-licensee': 'Other Crown tenure holder',
  'private-landowner': 'Private landowner',
} as const
export type Proponent = keyof typeof PROPONENTS

export const ACTIVITIES = {
  'construct-road': 'Construct a timber access road',
  'maintain-road': 'Maintain an existing non-FSR timber access road',
  'use-fsr': 'Use a Forest Service Road for timber harvesting',
  'publish-map': 'Publish a forest operations map under the FSP regime',
  'map-exemption': 'Request a forest operations map exemption under the FSP regime',
  'practice-exemption': 'Request an FPPR §91 practice exemption',
  'wildlife-exemption': 'Request an FPPR §92 wildlife exemption',
} as const

export const LAND_STATUSES = {
  crown: 'Crown land',
  private: 'Private land',
  mixed: 'Mixed or overlapping jurisdictions',
}
export const TENURE_TYPES = {
  'timber-sale': 'Timber Sale Licence',
  'other-eligible': 'Other eligible Forest Act tenure',
  'no-eligible': 'No eligible Forest Act tenure',
} as const
export const DISTRICTS = [...areas.districts].sort((a, b) => a.name.localeCompare(b.name))
export const MULTIPLE_DISTRICTS = 'multiple'
export const PLAN_COVERAGE = { yes: 'Yes', no: 'No' } as const

export interface ApprovalContext {
  proponent?: Proponent
  activity?: keyof typeof ACTIVITIES
  land?: keyof typeof LAND_STATUSES
  tenure?: keyof typeof TENURE_TYPES
  district?: string
  timberSalesPlan?: keyof typeof PLAN_COVERAGE
}

export type ApprovalRecord = NonNullable<Claim['decision']> & {
  outcome?: 'granted' | 'refused'
  area?: string
  conditions?: string
}

export const APPROVAL_STEPS = [
  'government-road',
  'road-permit',
  'road-use-permit',
  'road-use-exemption',
  'map-exemption',
  'tsm-consent',
  'practice-exemption',
  'wildlife-exemption',
] as const
export type ApprovalStepId = (typeof APPROVAL_STEPS)[number]

export interface SavedApprovalRecord {
  basis: string
  record: ApprovalRecord
}

export interface ApprovalCase {
  context: ApprovalContext
  records?: Partial<Record<ApprovalStepId, SavedApprovalRecord>>
}

const object = (raw: unknown) =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined
const choice = <T extends object>(values: T, key: unknown): keyof T | undefined =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(values, key) ? (key as keyof T) : undefined
const bounded = (value: unknown, length: number) => (typeof value === 'string' ? value.slice(0, length) : undefined)

export const parseProponent = (value: unknown) => choice(PROPONENTS, value)

export function parseApprovalCase(raw: unknown): ApprovalCase | undefined {
  const value = object(raw)
  const fields = object(value?.context)
  if (!fields) return undefined
  const district =
    fields.district === MULTIPLE_DISTRICTS || DISTRICTS.some((d) => d.code === fields.district)
      ? (fields.district as string)
      : undefined
  const records: NonNullable<ApprovalCase['records']> = {}
  const saved = object(value?.records)
  for (const id of APPROVAL_STEPS) {
    const entry = object(saved?.[id])
    const record = object(entry?.record)
    const basis = bounded(entry?.basis, 450)
    if (!record || !basis) continue
    records[id] = {
      basis,
      record: {
        by: bounded(record.by, 160) ?? '',
        date: typeof record.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.date) ? record.date : undefined,
        reference: bounded(record.reference, 250),
        area: bounded(record.area, 500),
        conditions: bounded(record.conditions, 1000),
        outcome: record.outcome === 'granted' || record.outcome === 'refused' ? record.outcome : undefined,
      },
    }
  }
  return {
    context: {
      proponent: parseProponent(fields.proponent),
      activity: choice(ACTIVITIES, fields.activity),
      land: choice(LAND_STATUSES, fields.land),
      tenure: choice(TENURE_TYPES, fields.tenure),
      timberSalesPlan: choice(PLAN_COVERAGE, fields.timberSalesPlan),
      district,
    },
    ...(Object.keys(records).length ? { records } : {}),
  }
}
