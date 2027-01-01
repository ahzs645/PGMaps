import { CaseReview } from '@/components/legal/CaseReview'
import { readTexts, useFspTexts } from '@/components/legal/useFspTexts'
import { fspSignals } from '@/lib/legal/ground/fspSignals'
import { unitsFromGroundRead } from '@/lib/legal/ground/fspUnits'
import { offerHints } from '@/components/legal/GroundOffers'
import {
  answerOffered,
  caseOffers,
  groundSignals,
  suggestedAnswers,
  takeOffer,
  type FactOffer,
} from '@/lib/legal/ground/caseOffers'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { landscapeSignals, type LandscapeReview } from '@/lib/legal/review/landscapeSignals'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { REVIEW_SCOPES, scopeInstruments, type ReviewScopeId } from '@/lib/legal/review/scopes'
import type { Pack, Scalar } from '../../../../packages/legal-rules/src/contract'
import type { LegalScenario } from '@/lib/legal/scenarios/scenarios'
import {
  approvalFootprintOf,
  caseScopeLabel,
  caseFootprint,
  caseGroundState,
  ENTERED_IN,
  type LegalCase,
} from '../reviewFile'
import { CaseGround } from './CaseGround'
import { CasePlans } from './CasePlans'
import { CaseScenarioPanel } from './ScenarioSection'
import { CaseSiteEvidence } from '../site-evidence/CaseSiteEvidence'
import type { ShapeCommands } from './CaseGround'

type ChangeReview = (id: string, review: ReviewCase) => void

/**
 * What the case's ground read offers its questions, and **Use**. The evidence step (the read and its offers) and the
 * review pane (the same offers under each question) both read it, so an answer used in one is used in the other.
 */
function caseGround(legalCase: LegalCase, library: Pack[], onChange: ChangeReview) {
  const ground = caseGroundState(legalCase)
  const read = ground.kind === 'current' ? ground.read : undefined
  const offers = legalCase.pitPart
    ? { facts: [], notMapped: {}, readOn: undefined }
    : caseOffers(legalCase.review, library, read, {
        stale: ground.kind === 'stale' ? ground.why : '',
        lead: legalCase.shape
          ? 'Read the ground under From the map, in the Evidence step,'
          : 'Add a shape to the case and read the ground',
      })
  const use = (item: FactOffer) =>
    offers.readOn && onChange(legalCase.id, takeOffer(legalCase.review, library, item, offers.readOn, ENTERED_IN))
  const answer = (item: FactOffer, value: Scalar | undefined) =>
    onChange(legalCase.id, answerOffered(legalCase.review, library, item, value, ENTERED_IN))
  return { read, offers, use, answer }
}

const NoCase = () => (
  <div className="p-3">
    <InlineAlert tone="info">Choose or add a case in Cases first.</InlineAlert>
  </div>
)

interface GroundProps {
  onPitAnswer: (id: string, key: string, value: string) => void
  onReference: (id: string, key: string, value: string) => void
  /** Adds a case in another scope on the selected case's shape and date. */
  onAddCase?: (scope: ReviewScopeId) => void
  /** Draw block and Import GeoJSON, offered where the case has no shape (`CaseGround`). */
  shapeCommands?: ShapeCommands
}

/**
 * Step 2, beside the review: what the selected case's answers can rest on. The example scenario it came from, the
 * site evidence measured on its shape, the ground read under it with the answers that read offers, and the forest
 * stewardship plans mapped over it. A gravel pit's footprint is checked from the review itself, so this step only
 * says so.
 */
export function CaseEvidenceStep({
  legalCase,
  library,
  onChange,
  scenario,
  onReplay,
  ...ground
}: {
  legalCase: LegalCase | undefined
  library: Pack[]
  onChange: ChangeReview
  /** The example scenario the case came from, with its other dates. */
  scenario?: LegalScenario
  onReplay?: (id: string, date: string) => void
} & GroundProps) {
  if (!legalCase) return <NoCase />
  const { read, offers, use, answer } = caseGround(legalCase, library, onChange)
  return (
    <div className="space-y-3 px-3 py-3" data-testid="legal-review-evidence">
      <h3 className="text-sm font-semibold text-foreground">Evidence for {legalCase.name}</h3>
      {scenario && (
        <CaseScenarioPanel
          scenario={scenario}
          date={legalCase.review.date}
          onReplay={(date) => onReplay?.(legalCase.id, date)}
        />
      )}
      {legalCase.pitPart ? (
        <p className="text-xs text-muted-foreground">
          This footprint’s map check and its records are in the review, under Land, mining and access review.
        </p>
      ) : (
        <>
          {/* Measured on an area only, so a case without one is not offered it. */}
          {caseFootprint(legalCase) && <CaseSiteEvidence key={`site-evidence:${legalCase.id}`} legalCase={legalCase} />}
          <CaseGround
            key={`ground:${legalCase.id}`}
            onAnswer={(key, value) => ground.onPitAnswer(legalCase.id, key, value)}
            onReference={(key, value) => ground.onReference(legalCase.id, key, value)}
            legalCase={legalCase}
            offers={offers}
            onUse={use}
            onOwnAnswer={answer}
            onAddCase={ground.onAddCase}
            shapeCommands={ground.shapeCommands}
          />
          <CasePlans read={read} />
        </>
      )}
    </div>
  )
}

/**
 * The main pane: the shared review over the selected case (where it stands, its date, what is raised and what is
 * left to answer), at a width a question reads at. It asks for any figure its forestry rules read from another tool.
 * A gravel pit's footprint is reviewed by its own checks and records instead.
 */
export function CaseReviewPane({
  legalCase,
  library,
  onChange,
  landscape,
  caseIndex,
  caseCount,
  onStepCase,
  ...ground
}: {
  legalCase: LegalCase | undefined
  library: Pack[]
  onChange: ChangeReview
  /** A landscape case on the same shape, whose figures a claim may cite (`landscapeOf`). */
  landscape?: LandscapeReview
  /** 0-based index of the current case and total case count for quick Prev/Next stepping. */
  caseIndex?: number
  caseCount?: number
  onStepCase?: (delta: -1 | 1) => void
} & GroundProps) {
  // The plans mapped over the shape, whose catalogued text a §12.4 or §12.5 claim may cite (`fspSignals`).
  const shownRead = legalCase && !legalCase.pitPart ? currentRead(caseGroundState(legalCase)) : undefined
  const fspUnits = unitsFromGroundRead(shownRead)
  const planIds = [...new Set((fspUnits ?? []).filter((u) => !u.sliver).map((u) => u.fspId))]
  const fspTexts = useFspTexts(planIds)
  if (!legalCase) return <NoCase />
  const { read, offers, use, answer } = caseGround(legalCase, library, onChange)
  return (
    // A question is a sentence: past about 80 characters a line it is harder to read, however wide the pane.
    <div className="mx-auto w-full max-w-3xl space-y-3 px-3 py-3">
      <div className="flex items-start justify-between gap-2">
        <h3 className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-foreground">
          <span className="min-w-0">{legalCase.name}</span>
          <Badge tone="neutral" size="sm">
            {caseScopeLabel(legalCase)}
          </Badge>
          <InfoTip label="Advisory findings" showLabel className="font-normal">
            {legalCase.pitPart
              ? 'These checks identify records to verify for this footprint. A title, permit or exemption must be confirmed from its governing instrument.'
              : 'A raised rule asks for review, never that the case fails, and nothing here decides that an exception applies.'}
          </InfoTip>
        </h3>
        {onStepCase && caseCount !== undefined && caseIndex !== undefined && caseCount > 1 && (
          <div role="group" className="flex shrink-0 items-center gap-0.5" aria-label="Switch case">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Previous case"
              title="Previous case"
              onClick={() => onStepCase(-1)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </Button>
            <span className="px-1 text-2xs tabular-nums text-muted-foreground">
              {caseIndex + 1}/{caseCount}
            </span>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Next case"
              title="Next case"
              onClick={() => onStepCase(1)}
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
      {legalCase.pitPart ? (
        <CaseGround
          key={`ground:${legalCase.id}`}
          onAnswer={(key, value) => ground.onPitAnswer(legalCase.id, key, value)}
          onReference={(key, value) => ground.onReference(legalCase.id, key, value)}
          legalCase={legalCase}
          offers={offers}
          onUse={use}
          onOwnAnswer={answer}
          onAddCase={ground.onAddCase}
          shapeCommands={ground.shapeCommands}
        />
      ) : (
        <CaseReview
          key={legalCase.id}
          hints={offerHints(offers, use)}
          suggestions={suggestedAnswers(legalCase.review, library, offers)}
          signals={[
            ...groundSignals(read, legalCase.review.date),
            ...landscapeSignals(landscape, legalCase.review.date),
            ...fspSignals(fspUnits, readTexts(fspTexts, planIds), library, shownRead?.readOn),
          ]}
          library={library}
          instruments={scopeInstruments(legalCase.scope)}
          review={legalCase.review}
          onChange={(review) => onChange(legalCase.id, review)}
          measurements={[]}
          measures={[]}
          defaultView="todo"
          enteredIn={ENTERED_IN}
          caseLabel={REVIEW_SCOPES[legalCase.scope].caseLabel}
          approvalFootprint={
            legalCase.scope === 'landscape' || legalCase.scope === 'view' ? undefined : approvalFootprintOf(legalCase)
          }
          testId="legal-review-case"
        />
      )}
    </div>
  )
}

const currentRead = (ground: ReturnType<typeof caseGroundState>) =>
  ground.kind === 'current' ? ground.read : undefined
