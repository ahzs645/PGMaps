import { useEffect, useRef, useState } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { ToolSection } from '@/components/ui/tool-section'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { HistoryDialog } from '../review/HistoryDialog'
import { entryOf, periodYears, shapeOf, type Plan, type ReviewCase } from '../plan'
import { readCase } from '@/lib/legal/review/caseReading'
import { DEFAULT_ENTERED_IN, extraPacks } from '@/lib/legal/review/caseEdits'
import { newReviewCase } from '@/lib/legal/review/scopes'
import { landscapeSignals } from '@/lib/legal/review/landscapeSignals'
import { CaseReview, useLibrary } from '@/components/legal/CaseReview'
import { GroundInstruments } from '../ground/GroundInstruments'
import { MackenzieOldForestSection } from '../MackenzieOldForestSection'
import {
  mackenzieEvidence,
  mackenzieNeedsOriginalRecords,
  MACKENZIE_ORIGINAL_RECORDS,
} from '../oldForest/mackenzieEvidence'
import { GROUND_READ_HELP } from '../ground/reachRows'
import { groundReadOf } from '../ground/record'
import { GrazingReview } from '../review/GrazingReview'
import { ReviewSummary } from '../review/ReviewSummary'
import { REVIEW_VIEWS, reviewViewAtom, VIEW_OF, type ReviewViewId } from '../state/reviewView'
import { PathwayCard } from '../review/PathwayCard'
import { measuredTrend, pathways, trendMeasurements, trendYearOf } from '../review/pathways'
import { RANGE_INSTRUMENT, rangeReviewFor } from '../review/rangeReview'
import { CROSSING_INSTRUMENTS, crossingsOf } from '../crossings/record'
import { unreviewedCandidates } from '../crossings/candidates'
import { CrossingsSection } from '../crossings/CrossingsSection'
import { crossingRollup, CROSSING_STANDING_WORDS } from '../crossings/standing'
import { shownResult } from '../usePlanAnalysis'
import { RecordsSection } from '../acquire/RecordsSection'
import { FspPanel } from '../acquire/FspPanel'
import { blockGaps } from '../acquire/gaps'
import { recordIdsOf } from '../acquire/record'
import type { ReviewSection, StepProps } from './types'
import { currentBlockRead, landOfferHints, landSignals, landSuggestions } from '../review/LandOffers'
import { readTexts, useFspTexts } from '@/components/legal/useFspTexts'
import { fspSignals } from '@/lib/legal/ground/fspSignals'
import { plansInForce, unitsFromGroundRead } from '@/lib/legal/ground/fspUnits'
import { currentTenureRead, TenureRecords } from '../review/TenureRecords'
import { keptTenureReadAtom } from '../state/tenure'
import { currentHarvestRestrictions, HarvestRestrictions } from '../review/HarvestRestrictions'
import { keptHarvestRestrictionsAtom } from '../state/harvestRestrictions'

/** The Prince George order is reviewed once for the landscape; every other instrument per block. */
export const ORDER_INSTRUMENT = 'bc.pgtsa.biodiversity'
const area = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

const freshCase = (selected: string[]): ReviewCase => ({ selected, date: profile.assessmentDate, sets: {} })
export const landscapeCase = (plan: Plan) =>
  plan.landscape.review ?? freshCase(profile.releases.filter((k) => k.startsWith(ORDER_INSTRUMENT + '@')))
export const blockCase = (plan: Plan, id: string) => plan.reviews[id] ?? newReviewCase('block')

/**
 * Step 5, in five views: a summary of the block first, then its questions, the land it is on (with
 * the order reviewed once for the landscape), its stream crossings and the records it rests on.
 */
export function ReviewStep({
  onHistoryOpenChange,
  plan,
  roads,
  reviewSection,
  edit,
  selectedBlock,
  selectBlock,
  analysis,
  openExport,
}: StepProps) {
  const library = useLibrary(defaults)
  const root = useRef<HTMLDivElement>(null)
  const [view, setView] = useAtom(reviewViewAtom)
  // The folded sections standing open: the first of each view, and any a link or the summary names.
  const [unfolded, setUnfolded] = useState<ReadonlySet<ReviewSection>>(
    () => new Set<ReviewSection>(['ground', 'records', ...(reviewSection ? [reviewSection] : [])]),
  )
  // The section to bring into view: the one a link named, then each the summary opens.
  const [target, setTarget] = useState<{ section: ReviewSection } | null>(
    reviewSection ? { section: reviewSection } : null,
  )
  // The view's own layout has settled by the next frame.
  useEffect(() => {
    if (!target) return
    const frame = requestAnimationFrame(() =>
      root.current?.querySelector(`[data-review-section="${target.section}"]`)?.scrollIntoView({ block: 'start' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [target])
  const openSection = (section: ReviewSection) => {
    setView(VIEW_OF[section])
    setUnfolded((was) => new Set([...was, section]))
    setTarget({ section })
  }
  const at = (id: ReviewSection) => ({ 'data-review-section': id, className: 'scroll-mt-24' })
  const fold = (id: ReviewSection) => ({
    open: unfolded.has(id),
    onOpenChange: (open: boolean) =>
      setUnfolded((was) => (open ? new Set([...was, id]) : new Set([...was].filter((x) => x !== id)))),
  })
  const result = shownResult(analysis)
  const block = plan.blocks.find((b) => b.id === selectedBlock) ?? null
  // The block's tenure records, read on the reviewer's click and kept for the session only.
  const tenure = useAtomValue(keptTenureReadAtom)
  const tenureRead = block ? currentTenureRead(plan, block, plan.reviewSchedule, tenure) : null
  const restrictions = useAtomValue(keptHarvestRestrictionsAtom)
  const restrictionsRead = block ? currentHarvestRestrictions(plan, block, plan.reviewSchedule, restrictions) : null
  // The plans the block's current ground read maps, whose text a §12.4 or §12.5 claim may cite.
  const groundRead = block
    ? currentBlockRead({ plan, block: block.id, schedule: plan.reviewSchedule, review: blockCase(plan, block.id) })
    : undefined
  const fspUnits = unitsFromGroundRead(groundRead)
  const planIds = [...new Set((fspUnits ?? []).filter((u) => !u.sliver).map((u) => u.fspId))]
  const fspTexts = useFspTexts(planIds)
  // A crossing's instruments are answered per crossing, never for the block.
  const blockInstruments = [...new Set(library.map((p) => p.id))].filter(
    (id) => id !== ORDER_INSTRUMENT && id !== RANGE_INSTRUMENT && !CROSSING_INSTRUMENTS.includes(id),
  )
  const trend = measuredTrend(plan, result)
  const reviewName = plan.schedules.find((s) => s.id === plan.reviewSchedule)?.name ?? ''
  const measurements = trendMeasurements(plan, trend, reviewName)
  const landscape = landscapeCase(plan)
  const orderPack = library.find(
    (p) => releaseKey(p) === landscape.selected.find((k) => k.startsWith(ORDER_INSTRUMENT + '@')),
  )
  const orderFacts = orderPack ? landscape.sets[releaseKey(orderPack)] : undefined
  const keepPacks = (next: Plan): Plan => ({
    ...next,
    packs: extraPacks(
      [
        landscapeCase(next),
        ...Object.values(next.reviews),
        ...(next.history ?? []).map((e) => e.review),
        ...(next.rangeReviews ?? []).map((r) => r.review),
        ...(next.crossings ?? []).map((c) => c.review),
      ],
      library,
      defaults,
    ),
  })
  const years = periodYears(plan.area.startYear)
  const listed = block ? crossingsOf(plan, block.id, plan.reviewSchedule) : []
  // Read but not added: counted beside the block's question, never an answer to it.
  const unreviewed = block ? unreviewedCandidates(plan, block.id, plan.reviewSchedule).length : 0
  const unreviewedText = unreviewed ? ` ${unreviewed} more read under Find crossings and not added.` : ''
  const crossingHints = {
    'stream-changes': listed.length
      ? `${listed.length} crossing${listed.length === 1 ? '' : 's'} listed under Streams for ${reviewName}.${unreviewedText}`
      : `No crossing is listed under Streams yet.${unreviewedText}`,
    'crossings-listed': listed.length
      ? `Listed for ${reviewName}: ${listed.map((c) => c.label).join(', ')}.${unreviewedText}`
      : `None listed for ${reviewName} yet; add each under Streams.${unreviewedText}`,
  }
  const blockOptions = {
    library,
    instruments: blockInstruments,
    review: block ? blockCase(plan, block.id) : freshCase([]),
    measurements: [],
    measures: [],
  }
  const enteredIn = DEFAULT_ENTERED_IN
  const reading = readCase({ ...blockOptions, enteredIn })
  const landscapeReading = readCase({
    library,
    instruments: [ORDER_INSTRUMENT],
    review: landscape,
    measurements,
    enteredIn,
  })
  const crossingsText = (() => {
    if (!block) return ''
    const rollup = crossingRollup(plan, block.id, plan.reviewSchedule, library)
    const read = unreviewed ? ` · ${unreviewed} read, not added` : ''
    return rollup.standing
      ? `${rollup.crossings.length} listed · ${CROSSING_STANDING_WORDS[rollup.standing]}${read}`
      : `None listed${read}`
  })()
  const statedFsp = block ? recordIdsOf(plan, block.id).fsp : undefined
  const mappedFsps = [...new Map((plansInForce(groundRead) ?? []).map((u) => [u.fspId, u])).values()]
  const fspText = statedFsp
    ? `FSP ${statedFsp.id}${statedFsp.amendment ? `, amendment ${statedFsp.amendment}` : ''} as stated`
    : mappedFsps.length === 1
      ? `FSP ${mappedFsps[0].fspId}, amendment ${mappedFsps[0].amendment} on the map, not stated`
      : 'Not stated'
  const gaps = block ? blockGaps(plan, library, block.id, plan.reviewSchedule).length : 0
  const asked = (plan.acquisition?.requests ?? []).filter(
    (r) => r.block === block?.id && r.schedule === plan.reviewSchedule,
  ).length
  const recordsText = gaps
    ? `${gaps} to get${asked ? ` · ${asked} requested` : ''}`
    : asked
      ? `${asked} requested`
      : 'None open'
  const chooseBlock = (
    <div className="p-3">
      <InlineAlert tone="info">Select a block here, on the map or in step 2.</InlineAlert>
    </div>
  )
  // The grazing record is keyed to the shape and harvest year: another version starts its own form.
  const range = block ? rangeReviewFor(plan, block).record : null
  const rangeKey = JSON.stringify([block?.id, range?.schedule, range?.footprint, range?.harvestYear])
  // Every part stays mounted, so a draft or a read in one is there when the reviewer comes back.
  const panel = (id: ReviewViewId) => ({
    role: 'tabpanel',
    id: `block-review-panel-${id}`,
    'aria-labelledby': `block-review-tab-${id}`,
    hidden: view !== id,
  })
  return (
    <div ref={root}>
      <div className="flex items-end gap-2 px-3 pb-2 pt-1">
        <SelectField
          label="Block to review"
          fieldClassName="min-w-0 flex-1"
          value={block?.id ?? ''}
          onValueChange={(id) => selectBlock(id || null)}
        >
          <option value="">Choose a block…</option>
          {plan.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        {block && (
          <HistoryDialog
            onHistoryOpenChange={onHistoryOpenChange}
            key={JSON.stringify([block.id, plan.reviewSchedule])}
            plan={plan}
            block={block}
            library={library}
            edit={(change) => edit((p) => keepPacks(change(p)))}
          />
        )}
      </div>
      <TabBar
        className="sticky top-0 z-10 bg-background px-2 [&>button]:flex-auto [&>button]:px-1"
        label="Parts of the review"
        variant="underline"
        stretch
        idPrefix="block-review"
        value={view}
        options={REVIEW_VIEWS}
        onChange={(next) => {
          setView(next)
          setTarget(null)
        }}
      />
      <div {...panel('summary')}>
        {block ? (
          <ReviewSummary
            key={JSON.stringify([block.id, plan.reviewSchedule])}
            plan={plan}
            block={block}
            schedule={plan.reviewSchedule}
            reading={reading}
            landscape={landscapeReading}
            streams={crossingsText}
            records={recordsText}
            fsp={fspText}
            open={openSection}
          />
        ) : (
          chooseBlock
        )}
      </div>
      <div {...panel('questions')}>
        {block ? (
          <>
            <div {...at('block')} className="scroll-mt-24 px-3 py-3">
              <CaseReview
                key={block.id}
                {...blockOptions}
                hints={{
                  ...landOfferHints({
                    plan,
                    block: block.id,
                    schedule: plan.reviewSchedule,
                    review: blockCase(plan, block.id),
                    library,
                    onChange: (review) =>
                      edit((p) => keepPacks({ ...p, reviews: { ...p.reviews, [block.id]: review } })),
                  }),
                  ...crossingHints,
                  nar: `The drawing’s gross area is ${area.format(blockAreaHa(block.shapes[0].geometry))} ha. Net area to be reforested needs its own survey and exclusions.`,
                  ...mackenzieEvidence(plan, block.id),
                }}
                suggestions={landSuggestions({
                  plan,
                  block: block.id,
                  schedule: plan.reviewSchedule,
                  review: blockCase(plan, block.id),
                  library,
                })}
                onChange={(review) => edit((p) => keepPacks({ ...p, reviews: { ...p.reviews, [block.id]: review } }))}
                caseLabel="Whole block"
                approvalFootprint={shapeSignature(
                  shapeOf(block, entryOf(plan, plan.reviewSchedule, block.id)).geometry,
                )}
                signals={[
                  ...(tenureRead?.signals ?? []),
                  ...landSignals({
                    plan,
                    block: block.id,
                    schedule: plan.reviewSchedule,
                    review: blockCase(plan, block.id),
                  }),
                  // The order's figure from the plan's landscape review, offered to the block's §12.4 claim.
                  ...landscapeSignals(
                    {
                      name: `The plan’s landscape review (${reviewName})`,
                      review: landscape,
                      packs: orderPack ? [orderPack] : [],
                      measurements,
                    },
                    blockCase(plan, block.id).date,
                  ),
                  ...fspSignals(
                    fspUnits,
                    readTexts(fspTexts, planIds),
                    library,
                    groundRead?.readOn,
                    recordIdsOf(plan, block.id).fsp,
                  ),
                ]}
                defaultView="todo"
                oneAtATime
                testId="block-planning-block-review"
              />
            </div>
            <ToolSection
              key={JSON.stringify(['grazing', block.id, plan.reviewSchedule])}
              title="Crown grazing and reforestation"
              summary="Grazing land"
              help="Review lease terms, range agreements and forest plan clauses for the selected schedule and block shape. Enter evidence from the governing documents and field record."
            >
              <GrazingReview
                key={rangeKey}
                plan={plan}
                block={block}
                library={library}
                scheduleName={reviewName}
                edit={edit}
                keepPacks={keepPacks}
              />
            </ToolSection>
          </>
        ) : (
          chooseBlock
        )}
      </div>
      <div {...panel('land')}>
        {block && (
          <ToolSection
            key={JSON.stringify(['ground', block.id, plan.reviewSchedule])}
            {...at('ground')}
            {...fold('ground')}
            title="On this ground"
            summary={(() => {
              const read = groundReadOf(plan, block.id, plan.reviewSchedule)
              return read ? `Read ${read.readOn}` : 'Not read'
            })()}
            help={GROUND_READ_HELP}
          >
            <GroundInstruments plan={plan} block={block} schedule={plan.reviewSchedule} library={library} />
          </ToolSection>
        )}
        {block && (
          <ToolSection
            key={JSON.stringify(['tenure', block.id, plan.reviewSchedule])}
            title="Tenure records"
            summary={
              tenureRead
                ? `${tenureRead.records.length} on the block · ${tenureRead.signals.length} bearing on an exception`
                : 'Not read'
            }
            help="The harvesting authorities, cut blocks and RESULTS openings on the block's ground, and what they record about a catastrophic or salvage harvest, a permit's issue date or a site plan exemption. Each is offered beside the exception it bears on; none answers a question or claims one."
          >
            <TenureRecords plan={plan} block={block} schedule={plan.reviewSchedule} />
          </ToolSection>
        )}
        {block && (
          <ToolSection
            key={JSON.stringify(['harvest-restrictions', block.id, plan.reviewSchedule])}
            title="Harvest restrictions"
            summary={
              restrictionsRead
                ? `${area.format(restrictionsRead.summary.footprintHa - restrictionsRead.summary.byClass[5].ha)} ha under a designation`
                : 'Not read'
            }
            help="The province's Generalized Forest Harvesting Restrictions method run on the block from DataBC's live layers: each hectare in the class of its highest-ranked designation, every overlap kept. A strategic screen, never a legal determination."
          >
            <HarvestRestrictions plan={plan} block={block} schedule={plan.reviewSchedule} />
          </ToolSection>
        )}
        <ToolSection
          {...at('landscape')}
          {...fold('landscape')}
          title="Prince George landscape order"
          help="Objective C is a landscape trend, so the order is reviewed once for the plan, reading the patch trend of the schedule under review. A pathway's determinations are the reviewer's; the model only measures."
          summary={reviewName}
        >
          {!plan.area.ndu && (
            <InlineAlert tone="info">Set the reporting unit in step 1 to measure the trend.</InlineAlert>
          )}
          <SelectField
            label="Measure the trend over"
            value={String(trendYearOf(plan))}
            onValueChange={(y) => edit((p) => ({ ...p, landscape: { ...p.landscape, trendYear: Number(y) } }))}
            description={`The schedule under review is ${reviewName}; change it in step 3.`}
          >
            {years.slice(1).map((y) => (
              <option key={y} value={y}>
                {y - 5}–{y}
              </option>
            ))}
          </SelectField>
          <div className="space-y-2" data-testid="block-planning-pathways">
            {pathways(plan, orderFacts, result).map((pathway) => (
              <PathwayCard key={pathway.id} pathway={pathway} plan={plan} edit={edit} />
            ))}
          </div>
          <CaseReview
            library={library}
            instruments={[ORDER_INSTRUMENT]}
            review={landscape}
            measurements={measurements}
            onChange={(review) => edit((p) => keepPacks({ ...p, landscape: { ...p.landscape, review } }))}
            caseLabel="Whole landscape"
            defaultView="todo"
            testId="block-planning-landscape-review"
          />
        </ToolSection>
        {block && mackenzieNeedsOriginalRecords(blockCase(plan, block.id)) ? (
          <ToolSection title="Mackenzie old forest (2008 order)" summary="Historical records needed">
            <InlineAlert tone="info">{MACKENZIE_ORIGINAL_RECORDS}</InlineAlert>
          </ToolSection>
        ) : (
          <MackenzieOldForestSection plan={plan} edit={edit} />
        )}
      </div>
      <div {...panel('streams')}>
        {block ? (
          <ToolSection
            key={JSON.stringify(['crossings', block.id, plan.reviewSchedule])}
            {...at('crossings')}
            title="Stream crossings"
            help="Each crossing the block's roads and harvesting make, answered on its own under the Water Sustainability Act and Regulation and FPPR §§55–57, 72 and 73, so a crossing with no authority is never hidden behind one that has one. The block's standing is the worst of its crossings, worked out each time. Every answer is the reviewer's."
          >
            <p className="text-xs text-muted-foreground">{reviewName}. Change the schedule under review in step 3.</p>
            <CrossingsSection
              plan={plan}
              roads={roads}
              edit={edit}
              block={block}
              schedule={plan.reviewSchedule}
              library={library}
              keepPacks={keepPacks}
            />
          </ToolSection>
        ) : (
          chooseBlock
        )}
      </div>
      <div {...panel('records')}>
        {!block && chooseBlock}
        {block && (
          <ToolSection
            key={JSON.stringify(['records', block.id, plan.reviewSchedule])}
            {...at('records')}
            {...fold('records')}
            title="Records to get"
            summary={recordsText}
            help="What the block's and its crossings' reviews cannot answer from public data, where to ask for each, drafted requests to copy, their status, and what came back as your transcription. Nothing is sent, and a received value answers a question only when you use it."
          >
            <p className="text-xs text-muted-foreground">{reviewName}. Change the schedule under review in step 3.</p>
            <RecordsSection
              plan={plan}
              edit={edit}
              block={block}
              schedule={plan.reviewSchedule}
              library={library}
              keepPacks={keepPacks}
              openExport={openExport}
            />
          </ToolSection>
        )}
        {block && (
          <ToolSection
            key={JSON.stringify(['fsp', block.id, plan.reviewSchedule])}
            {...at('fsp')}
            {...fold('fsp')}
            title="Forest stewardship plan"
            summary={fspText}
            help="Which plan the block's permit relied on and its amendment then: the units mapped over the block, each plan's amendments as the layer holds them, and the opening's stocking standard ids. The plan you state is your record; public data never settles the amendment."
          >
            <FspPanel plan={plan} edit={edit} block={block} schedule={plan.reviewSchedule} />
          </ToolSection>
        )}
      </div>
    </div>
  )
}
