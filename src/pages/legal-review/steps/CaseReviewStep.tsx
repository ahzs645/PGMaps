import { CaseReview } from '@/components/legal/CaseReview'
import { InlineAlert } from '@/components/ui/map-panels'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { REVIEW_SCOPES, scopeInstruments } from '@/lib/legal/review/scopes'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { LegalScenario } from '@/lib/legal/scenarios/scenarios'
import { ENTERED_IN, type LegalCase } from '../reviewFile'
import { CaseScenarioPanel } from './ScenarioSection'

/**
 * Step 2: the shared review over the selected case. This tool measures nothing (`measures={[]}`): every fact a release
 * binds to another tool's calculation is asked here, with that tool's figure typed in by the reviewer.
 */
export function CaseReviewStep({
  legalCase,
  library,
  onChange,
  scenario,
  onReplay,
}: {
  legalCase: LegalCase | undefined
  library: Pack[]
  onChange: (id: string, review: ReviewCase) => void
  /** The example scenario the case came from, with its other dates. */
  scenario?: LegalScenario
  onReplay?: (id: string, date: string) => void
}) {
  if (!legalCase)
    return (
      <div className="p-3">
        <InlineAlert tone="info">Choose or add a case in Cases first.</InlineAlert>
      </div>
    )
  return (
    <div className="space-y-2 px-1 py-2">
      <p className="px-2 text-xs text-muted-foreground">
        {legalCase.name} · {REVIEW_SCOPES[legalCase.scope].label}. Advisory findings: a raised rule asks for review,
        never that the case fails, and nothing here decides that an exception applies.
      </p>
      {scenario && (
        <div className="px-2">
          <CaseScenarioPanel
            scenario={scenario}
            date={legalCase.review.date}
            onReplay={(date) => onReplay?.(legalCase.id, date)}
          />
        </div>
      )}
      <CaseReview
        key={legalCase.id}
        library={library}
        instruments={scopeInstruments(legalCase.scope)}
        review={legalCase.review}
        onChange={(review) => onChange(legalCase.id, review)}
        measurements={[]}
        measures={[]}
        enteredIn={ENTERED_IN}
        caseLabel={REVIEW_SCOPES[legalCase.scope].caseLabel}
        testId="legal-review-case"
      />
    </div>
  )
}
