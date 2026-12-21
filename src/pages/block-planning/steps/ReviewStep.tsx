import { useEffect, useRef } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToolSection } from '@/components/ui/tool-section'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { HistoryDialog } from '../review/HistoryDialog'
import { saveRangeReview } from '../edits'
import { entryOf, periodYears, shapeOf, type Plan, type RangeReview, type ReviewCase } from '../plan'
import { extraPacks } from '@/lib/legal/review/caseEdits'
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
import { groundReadOf } from '../ground/record'
import { GrazingEvidence } from '../review/GrazingEvidence.tsx'
import { PathwayCard } from '../review/PathwayCard'
import { measuredTrend, pathways, trendMeasurements, trendYearOf } from '../review/pathways'
import { RANGE_INSTRUMENT, rangeReviewCurrent, rangeReviewFor } from '../review/rangeReview'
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
import { unitsFromGroundRead } from '@/lib/legal/ground/fspUnits'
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

/** Step 5: the order's landscape review with its two D.5 pathways, then the selected block's rules. */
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
  // Reveal the section a link named, once. The step's own layout has settled by the next frame.
  useEffect(() => {
    if (!reviewSection) return
    const frame = requestAnimationFrame(() =>
      root.current?.querySelector(`[data-review-section="${reviewSection}"]`)?.scrollIntoView({ block: 'start' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [reviewSection])
  const at = (id: ReviewSection) => ({ 'data-review-section': id, className: 'scroll-mt-16' })
  const opensAt = (id: ReviewSection) => reviewSection === id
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
  const grazing = block ? rangeReviewFor(plan, block) : null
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
  const updateRange = (change: Partial<Pick<RangeReview, 'reference' | 'review'>>) => {
    if (!block || !grazing) return
    edit((p) => {
      if (!rangeReviewCurrent(p, grazing.record)) return p
      const next = rangeReviewFor(p, block, grazing.record.schedule).record
      return keepPacks(saveRangeReview(p, { ...next, ...change }))
    })
  }
  const years = periodYears(plan.area.startYear)
  const listed = block ? crossingsOf(plan, block.id, plan.reviewSchedule) : []
  // Read but not added: counted beside the block's question, never an answer to it.
  const unreviewed = block ? unreviewedCandidates(plan, block.id, plan.reviewSchedule).length : 0
  const unreviewedText = unreviewed ? ` ${unreviewed} more read under Find crossings and not added.` : ''
  const crossingHints = {
    'stream-changes': listed.length
      ? `${listed.length} crossing${listed.length === 1 ? '' : 's'} listed under Stream crossings for ${reviewName}.${unreviewedText}`
      : `No crossing is listed under Stream crossings yet.${unreviewedText}`,
    'crossings-listed': listed.length
      ? `Listed for ${reviewName}: ${listed.map((c) => c.label).join(', ')}.${unreviewedText}`
      : `None listed for ${reviewName} yet; add each under Stream crossings below.${unreviewedText}`,
  }
  return (
    <div ref={root} className="space-y-1">
      {plan.blocks.length > 0 && (
        <SelectField label="Block to review" value={block?.id ?? ''} onValueChange={(id) => selectBlock(id || null)}>
          <option value="">Choose a block for historical or current review…</option>
          {plan.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
      )}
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
      <ToolSection
        {...at('landscape')}
        title="Landscape · Prince George order"
        help="Objective C is a landscape trend, so the order is reviewed once for the plan, reading the patch trend of the schedule under review. A pathway's determinations are the reviewer's; the model only measures."
        summary={`Trend from ${reviewName}`}
        defaultOpen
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
          dateNote="Separate from the year on the map."
          library={library}
          instruments={[ORDER_INSTRUMENT]}
          review={landscape}
          measurements={measurements}
          onChange={(review) => edit((p) => keepPacks({ ...p, landscape: { ...p.landscape, review } }))}
          caseLabel="Whole landscape"
          testId="block-planning-landscape-review"
        />
      </ToolSection>

      <ToolSection
        {...at('block')}
        title={block ? `Block · ${block.name}` : 'Block review'}
        help="The FPPR screens for one block. They flag a provision to review; none decides that a block complies or that an exception applies."
        summary={block ? 'FPPR and other instruments' : 'Select a block'}
        defaultOpen
      >
        {block ? (
          <CaseReview
            dateNote="Separate from the year on the map."
            key={block.id}
            library={library}
            instruments={blockInstruments}
            review={blockCase(plan, block.id)}
            measurements={[]}
            measures={[]}
            hints={{
              ...landOfferHints({
                plan,
                block: block.id,
                schedule: plan.reviewSchedule,
                review: blockCase(plan, block.id),
                library,
                onChange: (review) => edit((p) => keepPacks({ ...p, reviews: { ...p.reviews, [block.id]: review } })),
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
            approvalFootprint={shapeSignature(shapeOf(block, entryOf(plan, plan.reviewSchedule, block.id)).geometry)}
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
            testId="block-planning-block-review"
          />
        ) : (
          <InlineAlert tone="info">Select a block here, on the map or in step 2.</InlineAlert>
        )}
      </ToolSection>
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
      {block && (
        <ToolSection
          key={JSON.stringify(['crossings', block.id, plan.reviewSchedule])}
          {...at('crossings')}
          title="Stream crossings"
          summary={(() => {
            const rollup = crossingRollup(plan, block.id, plan.reviewSchedule, library)
            const read = unreviewed ? ` · ${unreviewed} read, not added` : ''
            return rollup.standing
              ? `${rollup.crossings.length} listed · ${CROSSING_STANDING_WORDS[rollup.standing]}${read}`
              : `None listed${read}`
          })()}
          help="Each crossing the block's roads and harvesting make, answered on its own under the Water Sustainability Act and Regulation and FPPR §§55–57, 72 and 73, so a crossing with no authority is never hidden behind one that has one. The block's standing is the worst of its crossings, worked out each time. Every answer is the reviewer's."
          defaultOpen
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
      )}
      {block && (
        <ToolSection
          key={JSON.stringify(['fsp', block.id, plan.reviewSchedule])}
          {...at('fsp')}
          defaultOpen={opensAt('fsp')}
          title="Forest stewardship plan"
          summary={(() => {
            const fsp = recordIdsOf(plan, block.id).fsp
            return fsp ? `FSP ${fsp.id}${fsp.amendment ? `, amendment ${fsp.amendment}` : ''} as stated` : 'Not stated'
          })()}
          help="Which plan the block's permit relied on and its amendment then: the units mapped over the block, each plan's amendments as the layer holds them, and the opening's stocking standard ids. The plan you state is your record; public data never settles the amendment."
        >
          <FspPanel plan={plan} edit={edit} block={block} schedule={plan.reviewSchedule} />
        </ToolSection>
      )}
      {block && (
        <ToolSection
          key={JSON.stringify(['records', block.id, plan.reviewSchedule])}
          {...at('records')}
          defaultOpen={opensAt('records')}
          title="Records to get"
          summary={(() => {
            const gaps = blockGaps(plan, library, block.id, plan.reviewSchedule)
            const asked = (plan.acquisition?.requests ?? []).filter(
              (r) => r.block === block.id && r.schedule === plan.reviewSchedule,
            ).length
            return gaps.length
              ? `${gaps.length} to get${asked ? ` · ${asked} requested` : ''}`
              : asked
                ? `${asked} requested`
                : 'None open'
          })()}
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
      {block && mackenzieNeedsOriginalRecords(blockCase(plan, block.id)) ? (
        <ToolSection title="Mackenzie old forest (2008 order)" summary="Historical records needed">
          <InlineAlert tone="info">{MACKENZIE_ORIGINAL_RECORDS}</InlineAlert>
        </ToolSection>
      ) : (
        <MackenzieOldForestSection plan={plan} edit={edit} />
      )}
      {block && grazing && (
        <ToolSection
          key={JSON.stringify([
            block.id,
            grazing.record.schedule,
            grazing.record.footprint,
            grazing.record.harvestYear,
          ])}
          title="Crown grazing and reforestation"
          summary={`${reviewName} · ${grazing.record.harvestYear ?? 'No harvest scheduled'}`}
          help="Review lease terms, range agreements and forest plan clauses for the selected schedule and block shape. Enter evidence from the governing documents and field record."
        >
          <p className="text-xs text-muted-foreground">
            {reviewName} · {block.shapes.find((s) => s.id === grazing.record.shape)?.name} ·{' '}
            {grazing.record.harvestYear ?? 'No harvest scheduled'}. For an existing cutblock, record the original
            harvest and current silviculture activity in the evidence. Change the schedule under review in step 3.
          </p>
          {grazing.stale && (
            <InlineAlert tone="info">The shape or harvest year changed. Enter evidence for this version.</InlineAlert>
          )}
          <FormField label="Documents and observations" description="Record file IDs, plan clauses, dates and links.">
            <textarea
              className={FORM_INPUT_CLASS}
              rows={3}
              maxLength={20000}
              defaultValue={grazing.record.reference ?? ''}
              onBlur={(e) => {
                const reference = e.currentTarget.value.trim() || undefined
                if (reference !== grazing.record.reference) updateRange({ reference })
              }}
            />
          </FormField>
          <GrazingEvidence plan={plan} block={block} schedule={grazing.record.schedule} library={library} />
          <CaseReview
            dateNote="Separate from the year on the map."
            library={library}
            instruments={[RANGE_INSTRUMENT]}
            review={grazing.record.review}
            measurements={[]}
            hints={{
              'land-act-lease': 'Start with the Crown lands file in Tantalis and confirm it against the signed lease.',
              'range-act-agreement': 'Start with the RAN file on the Range Tenure layer and confirm the agreement.',
              'permanent-grazing-opening':
                'Use the proposed permanent opening footprint. Natural regeneration still aims to establish a free-growing stand.',
              'exclusive-range-use': 'Seasonal grazing on land managed for both timber and forage is shared use.',
              'plan-conflict':
                'Use the exact approved clause and record which activity, footprint and dates it covers.',
              'land-act-designation':
                'Mapped evidence lists §15, §16 and §17 designations of any purpose. GATOR, searched by the Crown lands file with tenure history on, gives the effective date.',
              'designation-terms-restrict':
                'The terms are in the signed notice of establishment and any land use report; ask the designation holder (GATOR’s interest holder) for them.',
              'ada-sra-applicable':
                'The mapped ADA and SRA polygons are a candidate: the order’s maps are not for legal purposes. Confirm coverage with the district.',
              'ada-sra-excluded':
                'Compare the permit or range schedule’s date with the order’s Gazette date (it was made on 21 November 2006).',
              'ada-sra-pathway':
                'For an existing opening, answer for the harvest that made it: a Part B harvest keeps Part C.5 for its reforestation.',
              'exempt-purpose':
                'A clearcut of beetle-killed timber is not restricted to a listed purpose. Removing individual dead trees from a living stand may be (h), which keeps a 12-month stocking standard.',
              'nar-reserved':
                'An ADA’s mapping alone is not a reservation. Ask the district whether the agricultural ground can be reserved in the cutting permit or site plan.',
              'no-reforestation-intended':
                'Leaving cut ground open needs a basis: FPPR §44(3)(d), reserved ground, or the minister’s exemption under FPPR §91.',
              'natural-regen-meets-standard':
                'Weigh seed source, grass and shrub competition, and browsing and trampling under the grazing schedule against the stocking standard and regeneration date.',
            }}
            onChange={(review) => updateRange({ review })}
            caseLabel="Schedule and block"
            testId="block-planning-range-review"
          />
        </ToolSection>
      )}
      {block && (
        <ToolSection
          key={JSON.stringify(['ground', block.id, plan.reviewSchedule])}
          {...at('ground')}
          defaultOpen={opensAt('ground')}
          title="On this ground"
          summary={(() => {
            const read = groundReadOf(plan, block.id, plan.reviewSchedule)
            return read ? `Read ${read.readOn}` : 'Not read'
          })()}
          help="Which legal instruments are mapped on the block shape under review, and what each can reach for harvest, replanting, roads and grazing, with the provision each answer rests on. A screen to plan the review, never a legal determination."
        >
          <GroundInstruments plan={plan} block={block} schedule={plan.reviewSchedule} library={library} />
        </ToolSection>
      )}
    </div>
  )
}
