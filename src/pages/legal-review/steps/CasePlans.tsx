import { DisclosureCard } from '@/components/ui/disclosure'
import { FspPlanText, FspUnitList } from '@/components/legal/FspPlanText'
import { unitsFromGroundRead } from '@/lib/legal/ground/fspUnits'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'

/**
 * The forest stewardship plans whose units the case's ground read maps over its shape, and what a
 * catalogued plan says for those units (`catalogue/fsp/`), with the block planner's plan text. Read
 * only: where the units lie says nothing of which plan or amendment a permit relied on, and a plan's
 * text answers no question here. Shown only from a read that is current for the case.
 */
export function CasePlans({ read }: { read: GroundRead | undefined }) {
  const units = unitsFromGroundRead(read)
  if (!units) return null
  const planIds = [...new Set(units.filter((u) => !u.sliver).map((u) => u.fspId))]
  return (
    <div data-testid="case-plans">
      <DisclosureCard
        title="Forest stewardship plans"
        summary={
          units.length
            ? `${planIds.length} ${planIds.length === 1 ? 'plan' : 'plans'} mapped over the shape`
            : 'None mapped over the shape'
        }
        help={
          <>
            The forest development units the ground read maps over the case’s shape, and the provisions a catalogued
            plan sets for those units, quoted from its published PDF. Where a plan’s units lie says nothing of which
            plan or amendment a permit relied on: that is the plan’s records, and your answer.
          </>
        }
      >
        <div className="space-y-2 text-xs">
          {units.length ? (
            <FspUnitList units={units} shape="shape" />
          ) : (
            <p className="text-muted-foreground">No forest development unit is mapped over this shape.</p>
          )}
          <FspPlanText fspIds={planIds} units={units} shape="shape" />
        </div>
      </DisclosureCard>
    </div>
  )
}
