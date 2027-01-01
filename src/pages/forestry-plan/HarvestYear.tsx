import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { setEntry } from '../block-planning/edits'
import { entryIsOwn, requestedEntry } from '../block-planning/fieldPlan'
import { YEAR_RANGE, type Plan } from '../block-planning/plan'
import { joined } from './wording'

/** Changes the year this schedule cuts the block, from the plan itself. Its treatments move with it. */
export function HarvestYear({
  plan,
  scheduleId,
  blockId,
  busy,
  save,
}: {
  plan: Plan
  scheduleId: string
  blockId: string
  busy: boolean
  save: (edit: (plan: Plan) => Plan) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const { year } = requestedEntry(plan, scheduleId, blockId)
  const next = Number(text)
  const valid = Number.isInteger(next) && next >= YEAR_RANGE[0] && next <= YEAR_RANGE[1]
  const moves = plan.schedules.filter((s) => s.follows?.schedule === scheduleId && !entryIsOwn(plan, s.id, blockId))
  return (
    <Popover
      open={open}
      onOpenChange={(now) => {
        setOpen(now)
        if (now) setText(String(year ?? plan.area.startYear))
      }}
    >
      <PopoverTrigger asChild>
        <Button size="icon-xs" variant="ghost" aria-label="Change harvest year" disabled={busy}>
          <Pencil aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-3 text-sm">
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid) return
            setOpen(false)
            if (next !== year)
              save((p) => setEntry(p, scheduleId, blockId, { ...requestedEntry(p, scheduleId, blockId), year: next }))
          }}
        >
          <FormField label="Harvest year">
            <input
              className={FORM_ROW_INPUT_CLASS}
              type="number"
              min={YEAR_RANGE[0]}
              max={YEAR_RANGE[1]}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </FormField>
          {moves.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {joined(moves.map((s) => s.name))} {moves.length === 1 ? 'moves' : 'move'} with it.
            </p>
          )}
          <Button size="sm" type="submit" disabled={!valid}>
            Save year
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
