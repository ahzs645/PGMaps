import { lazy, Suspense, useState } from 'react'
import type { CrossingRegister } from '../crossingRegister'
import { RoadSection } from '../SidebarParts'
import type { RoadWorkspace } from '../useRoadWorkspace'

// The review loads the rule library: only when its section is opened, never with the designer.
const RoadLegalReview = lazy(() => import('./RoadLegalReview'))

/**
 * Review → *Legal review*: the road's FPPR rules and each mapped crossing's, from the shared review. Folded and
 * unmounted until opened. Guide: docs/forestry-road-design/legal-review.md.
 */
export function RoadLegalSection({
  workspace,
  register,
  drainageStale,
}: {
  workspace: RoadWorkspace
  register: CrossingRegister
  drainageStale: boolean
}) {
  const [open, setOpen] = useState(false)
  const kept = workspace.alignment.legal
  const answered = (kept?.road ? 1 : 0) + Object.keys(kept?.crossings ?? {}).length
  return (
    <RoadSection
      title="Legal review"
      summary={answered ? `${answered} case${answered === 1 ? '' : 's'} recorded` : 'FPPR road and crossing rules'}
      open={open}
      onOpenChange={setOpen}
      help="The FPPR's road rules for the active road (natural drainage, riparian management areas, licensed intakes) and the crossing rules for each mapped crossing, read as versioned rules with every citation opening the law. The road inside riparian screening areas and the cross-drain candidates without a culvert are filled in from what Review measures; everything else is your answer. Advisory: a raised rule asks for review, never that the road is unlawful."
      data-testid="road-legal-section"
    >
      {open && (
        <Suspense fallback={<p className="text-xs text-muted-foreground">Loading the rules…</p>}>
          <RoadLegalReview workspace={workspace} register={register} drainageStale={drainageStale} />
        </Suspense>
      )}
    </RoadSection>
  )
}
