import profile from '../../../../packages/legal-rules/forestry-profile.json'
import type { Plan } from '../plan'
import { groundReadCurrent, type GroundRead } from './record'
import { watershedRows } from '@/lib/legal/ground/watershedReview'

export function watershedReview(plan: Plan, read: GroundRead) {
  if (!groundReadCurrent(plan, read)) return []
  const date = plan.reviews[read.block]?.date ?? profile.assessmentDate
  const permit = plan.acquisition?.ids?.find((r) => r.block === read.block)
  return watershedRows(read, date, permit)
}
