import { CaseReview, useLibrary } from '@/components/legal/CaseReview'
import { OfferHint } from '@/components/legal/OfferHint'
import { defaults } from '@/lib/legal/library'
import { setFact } from '@/lib/legal/review/caseEdits'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { DEFAULT_ASSESSMENT_DATE } from '@/lib/legal/review/scopes'
import { releaseKey } from '../../../packages/legal-rules/src/contract'
import { ENTERED_IN, objectiveOffer, VIA_MEASURES, VIEW_INSTRUMENTS, viaMeasurements, viewCase } from './legalCheck'
import type { RunFigures } from './runFigures'
import type { VisualQualityClassId } from './vqo'

export interface LegalObjectiveCheckProps {
  /** `ViaReview.legal`: the case as recorded, absent until the reviewer first answers. */
  review: ReviewCase | undefined
  onChange: (next: ReviewCase) => void
  /** The run's figures through the one readiness rule. */
  figures: RunFigures
  /** The landform the run assesses, for the objective offered beside the `vqo` question. */
  landform: { name: string; objectiveId: VisualQualityClassId } | null
  /** Where the assessment station is, for the measurement's evidence. */
  stationLabel: string | null
}

/**
 * Step 5's legal check: the visual quality objective's rules, with the run's perspective figure
 * handed over as measured (`legalCheck.ts`). The finding is a screen beside the VIA's own rating:
 * the category's definition in FPPR s. 1.1 stays the reviewer's judgement.
 */
export function LegalObjectiveCheck({ review, onChange, figures, landform, stationLabel }: LegalObjectiveCheckProps) {
  const library = useLibrary(defaults)
  const current = viewCase(review, DEFAULT_ASSESSMENT_DATE, library)
  const vqoPack = library.find((p) => VIEW_INSTRUMENTS.includes(p.id) && current.selected.includes(releaseKey(p)))
  const offer = objectiveOffer(landform, vqoPack)
  const answered = vqoPack ? current.sets[releaseKey(vqoPack)]?.facts.find((f) => f.id === 'vqo')?.value : undefined
  return (
    <div className="space-y-2" data-testid="visuals-legal-check">
      <p className="text-xs text-muted-foreground">
        A screen of the objective&apos;s rules beside your rating, never a determination that the block complies. The
        run&apos;s perspective figure is filled in when the run is ready, and withheld otherwise.
      </p>
      <CaseReview
        library={library}
        instruments={[...VIEW_INSTRUMENTS]}
        review={current}
        onChange={onChange}
        measurements={viaMeasurements(figures, stationLabel)}
        measures={VIA_MEASURES}
        enteredIn={ENTERED_IN}
        caseLabel="Whole assessment"
        hints={
          offer && vqoPack
            ? {
                vqo: (
                  <OfferHint
                    testId="visuals-legal-vqo-offer"
                    shown={offer.value}
                    basis={offer.basis}
                    answered={answered === offer.value}
                    onUse={() => onChange(setFact(current, vqoPack, 'vqo', offer.value, offer.basis, ENTERED_IN))}
                  />
                ),
              }
            : {}
        }
        testId="visuals-legal-review"
      />
    </div>
  )
}
