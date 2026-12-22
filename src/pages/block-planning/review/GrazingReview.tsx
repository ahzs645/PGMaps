import { CaseReview } from '@/components/legal/CaseReview'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import { saveRangeReview } from '../edits'
import type { Block, Plan, RangeReview } from '../plan'
import { GrazingEvidence } from './GrazingEvidence.tsx'
import { RANGE_INSTRUMENT, rangeReviewCurrent, rangeReviewFor } from './rangeReview'

const HINTS = {
  'land-act-lease': 'Start with the Crown lands file in Tantalis and confirm it against the signed lease.',
  'range-act-agreement': 'Start with the RAN file on the Range Tenure layer and confirm the agreement.',
  'permanent-grazing-opening':
    'Use the proposed permanent opening footprint. Natural regeneration still aims to establish a free-growing stand.',
  'exclusive-range-use': 'Seasonal grazing on land managed for both timber and forage is shared use.',
  'plan-conflict': 'Use the exact approved clause and record which activity, footprint and dates it covers.',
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
}

/** Crown grazing and reforestation, for the schedule and shape under review (`docs/forestry-crown-grazing.md`). */
export function GrazingReview({
  plan,
  block,
  library,
  scheduleName,
  edit,
  keepPacks,
}: {
  plan: Plan
  block: Block
  library: Pack[]
  scheduleName: string
  edit: (change: (plan: Plan) => Plan) => void
  keepPacks: (next: Plan) => Plan
}) {
  const { record, stale } = rangeReviewFor(plan, block)
  const update = (change: Partial<Pick<RangeReview, 'reference' | 'review'>>) =>
    edit((p) => {
      if (!rangeReviewCurrent(p, record)) return p
      const next = rangeReviewFor(p, block, record.schedule).record
      return keepPacks(saveRangeReview(p, { ...next, ...change }))
    })
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {scheduleName} · {block.shapes.find((s) => s.id === record.shape)?.name} ·{' '}
        {record.harvestYear ?? 'No harvest scheduled'}. For an existing cutblock, record the original harvest and
        current silviculture activity in the evidence. Change the schedule under review in step 3.
      </p>
      {stale && (
        <InlineAlert tone="info">The shape or harvest year changed. Enter evidence for this version.</InlineAlert>
      )}
      <FormField label="Documents and observations" description="Record file IDs, plan clauses, dates and links.">
        <textarea
          className={FORM_INPUT_CLASS}
          rows={3}
          maxLength={20000}
          defaultValue={record.reference ?? ''}
          onBlur={(e) => {
            const reference = e.currentTarget.value.trim() || undefined
            if (reference !== record.reference) update({ reference })
          }}
        />
      </FormField>
      <GrazingEvidence plan={plan} block={block} schedule={record.schedule} library={library} />
      <CaseReview
        library={library}
        instruments={[RANGE_INSTRUMENT]}
        review={record.review}
        measurements={[]}
        hints={HINTS}
        onChange={(review) => update({ review })}
        caseLabel="Schedule and block"
        defaultView="todo"
        testId="block-planning-range-review"
      />
    </>
  )
}
