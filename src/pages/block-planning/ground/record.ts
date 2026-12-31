/**
 * A block's ground read as the plan keeps it (`Plan.groundReads`, one a block and schedule, keyed to
 * the footprint). The read's own shape, its parser and its wording moved to shared code
 * (`src/lib/legal/ground/groundRecord.ts`) so the legal review tool keeps one for a case; the plan's
 * keying stays here. DOM- and network-free.
 */
import { entryOf, shapeOf, type Block, type Plan } from '../plan'
import { shapeSignature } from '../records'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'

export * from '@/lib/legal/ground/groundRecord'

/** The shape a block takes under a schedule, and its signature: what a read is keyed to. */
export function groundFootprint(plan: Plan, block: Block, schedule: string) {
  const shape = shapeOf(block, entryOf(plan, schedule, block.id))
  return { shape, signature: shapeSignature(shape.geometry) }
}

/** The read kept for a block and schedule, if any. */
export const groundReadOf = (plan: Plan, block: string, schedule: string) =>
  plan.groundReads?.find((r) => r.block === block && r.schedule === schedule)

/** Whether a read describes the block's footprint under its schedule as it stands now. */
export function groundReadCurrent(plan: Plan, read: GroundRead): boolean {
  const block = plan.blocks.find((b) => b.id === read.block)
  if (!block || !plan.schedules.some((s) => s.id === read.schedule)) return false
  const { shape, signature } = groundFootprint(plan, block, read.schedule)
  return read.shape === shape.id && read.footprint === signature
}

/** Keeps a read, replacing the block and schedule's earlier one. A read for other ground is refused. */
export function saveGroundRead(plan: Plan, read: GroundRead): Plan {
  if (!groundReadCurrent(plan, read)) return plan
  return {
    ...plan,
    groundReads: [
      ...(plan.groundReads ?? []).filter((r) => r.block !== read.block || r.schedule !== read.schedule),
      read,
    ],
  }
}
