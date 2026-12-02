import { useState } from 'react'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { FspPlanText as SharedPlanText, type FspCardPlace } from '@/components/legal/FspPlanText'
import type { FspCard } from '@/lib/legal/fspText'
import { setFspCardRecord } from '../edits'
import type { Plan } from '../plan'
import type { FspUnit } from './fsp'
import { CARD_STATE_LABELS, CARD_STATES, fspCardKey, type CardState, type FspCardRecord } from './record'
import { localToday } from './RecordsSection'

type Edit = (change: (plan: Plan) => Plan) => void
/** Where a card's record is kept and how it is changed. */
interface CardContext {
  plan: Plan
  edit: Edit
  block: string
}

const recordOf = (ctx: CardContext, card: FspCard, place: FspCardPlace) => {
  const key = { block: ctx.block, ...place, card: card.id }
  return { key, record: ctx.plan.acquisition?.cards?.find((r) => fspCardKey(r) === fspCardKey(key)) }
}

/**
 * The shared plan text (`src/components/legal/FspPlanText.tsx`) with the planner's record of each
 * card on the block (`Plan.acquisition.cards`), which nothing PGMaps calculates or raises reads.
 */
export function FspPlanText({
  fspIds,
  units,
  stated,
  ...ctx
}: {
  fspIds: string[]
  units: FspUnit[] | null
  stated?: { id: string; amendment?: string }
} & CardContext) {
  return (
    <SharedPlanText
      fspIds={fspIds}
      units={units}
      stated={stated}
      cards={{
        summary: (card, place) => CARD_STATE_LABELS[recordOf(ctx, card, place).record?.state ?? 'open'],
        form: (card, place) => <CardRecordForm card={card} place={place} ctx={ctx} />,
      }}
    />
  )
}

/** The reviewer's record of one card on the block. */
function CardRecordForm({ card, place, ctx }: { card: FspCard; place: FspCardPlace; ctx: CardContext }) {
  const { key, record } = recordOf(ctx, card, place)
  const received = (ctx.plan.acquisition?.received ?? []).filter((r) => r.block === ctx.block)
  const [note, setNote] = useState(record?.note ?? '')
  const save = (change: Partial<Pick<FspCardRecord, 'state' | 'note' | 'received'>>) =>
    ctx.edit((p) =>
      setFspCardRecord(p, {
        ...key,
        state: record?.state ?? 'open',
        note: record?.note,
        received: record?.received,
        ...change,
        on: localToday(),
      }),
    )
  return (
    <>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <FormField label="Your record" group>
          <StyledSelect
            aria-label={`Your record: ${card.title}`}
            value={record?.state ?? 'open'}
            options={CARD_STATES.map((s) => ({ value: s, label: CARD_STATE_LABELS[s] }))}
            onValueChange={(state) => save({ state: state as CardState })}
          />
        </FormField>
        <FormField label="Evidence received" group>
          <StyledSelect
            aria-label={`Evidence received: ${card.title}`}
            value={record?.received ?? ''}
            options={[{ value: '', label: 'None linked' }, ...received.map((r) => ({ value: r.id, label: r.title }))]}
            onValueChange={(id) => save({ received: id || undefined })}
          />
        </FormField>
        <FormField label="Note" className="col-span-2">
          <input
            className={FORM_INPUT_CLASS}
            aria-label={`Note: ${card.title}`}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== (record?.note ?? '') && save({ note })}
          />
        </FormField>
      </div>
      <p className="text-2xs text-muted-foreground">
        Your record of this step on the block: it is not a finding, and nothing PGMaps calculates or raises reads it.
      </p>
    </>
  )
}
