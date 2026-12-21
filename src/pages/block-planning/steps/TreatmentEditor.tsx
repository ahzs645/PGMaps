import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField, FORM_INPUT_CLASS, NumberField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InsetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { setEntry } from '../edits'
import { requestedEntry, standWindow, YEAR_RANGE, type Block, type Schedule } from '../plan'
import {
  duration,
  evaluateTreatments,
  finalCut,
  MAX_TREATMENTS,
  parseTreatments,
  type Treatment,
} from '../standDynamics'
import type { StepProps } from './types'

const shelterwood: Treatment[] = [
  { name: 'First entry', delay: 15, minAge: 60, removePercent: 30 },
  { name: 'Follow-up', delay: 15, minAge: 65, removePercent: 35 },
  { ...finalCut, minAge: 80 },
]

export function TreatmentEditor({
  plan,
  block,
  schedule,
  edit,
  close,
}: Pick<StepProps, 'plan' | 'edit'> & {
  block: Block
  schedule: Schedule
  close: () => void
}) {
  const entry = requestedEntry(plan, schedule.id, block.id)
  const [stages, setStages] = useState(entry.treatments ?? [finalCut])
  const [start, setStart] = useState((entry.year ?? plan.area.startYear) - duration(stages))
  const finalYear = start + duration(stages)
  const horizon = standWindow(plan)
  const run = evaluateTreatments(horizon, block.stand, finalYear, stages)
  function validation() {
    if (!Number.isInteger(start) || start < YEAR_RANGE[0] || finalYear > YEAR_RANGE[1])
      return `Use whole treatment years between ${YEAR_RANGE[0]} and ${YEAR_RANGE[1]}.`
    try {
      parseTreatments(stages, block.name)
      return null
    } catch (e) {
      return e instanceof Error ? e.message : 'Check the treatments.'
    }
  }
  const problem = validation()
  const update = (i: number, next: Partial<Treatment>) =>
    setStages(stages.map((t, j) => (j === i ? { ...t, ...next } : t)))
  const save = (year: number | null, treatments?: Treatment[]) => {
    edit((p) => setEntry(p, schedule.id, block.id, { year, shape: entry.shape, treatments }))
    close()
  }
  return (
    <DialogShell
      title="Treatment package"
      eyebrow={block.name + ' · ' + schedule.name}
      subtitle="Moving the first activity shifts the whole sequence. Only the final cut starts a new patch age."
      onClose={close}
      bodyClassName="space-y-4"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {entry.treatments && (
            <Button className="mr-auto" variant="ghost" onClick={() => save(null)}>
              Cancel all treatments
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            Discard
          </Button>
          <Button disabled={!!problem} onClick={() => save(finalYear, parseTreatments(stages, block.name))}>
            Save package
          </Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-end gap-2">
        <NumberField
          label="First year"
          fieldClassName="w-28"
          value={start}
          onValueChange={setStart}
          min={YEAR_RANGE[0]}
          max={YEAR_RANGE[1]}
        />
        <Button variant="outline" size="field" onClick={() => setStages(shelterwood)}>
          Shelterwood
        </Button>
        <Button variant="outline" size="field" onClick={() => setStages([finalCut])}>
          Single cut
        </Button>
        <InfoTip label="Treatment settings" className="mb-2">
          Adjust ages, intervals and percentages to match the stand prescription. Set the minimum age to 0 to skip the
          age check. Each cut removes a share of the remaining volume.
        </InfoTip>
      </div>
      {problem ? (
        <InlineAlert tone="error">{problem}</InlineAlert>
      ) : run.reason ? (
        <InlineAlert tone="warning" title="All activities deferred">
          {run.reason}. Saving keeps the dates for editing and leaves the block uncut.
        </InlineAlert>
      ) : (
        <InlineAlert tone="success" title={`Patch year · ${finalYear}`}>
          All activities fit the age checks and the {horizon.first}–{horizon.last} horizon.
        </InlineAlert>
      )}
      <div className="space-y-2">
        {run.steps.map((s, i) => {
          const last = i === stages.length - 1
          return (
            <InsetBox key={i} padding="lg" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold tabular-nums">
                  {s.year} · {last ? 'Stand replacement' : 'Partial cut'}
                </span>
                {!last && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove activity ${i + 1}`}
                    onClick={() => setStages(stages.filter((_, j) => i !== j))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-[2fr_1fr_1fr_1fr]">
                <FormField label="Activity">
                  <input
                    aria-label={`Activity ${i + 1}`}
                    className={FORM_INPUT_CLASS}
                    maxLength={80}
                    value={s.name}
                    onChange={(e) => update(i, { name: e.target.value })}
                  />
                </FormField>
                <NumberField
                  label="Min. age (yr)"
                  min={0}
                  max={2000}
                  value={s.minAge}
                  onValueChange={(minAge) => update(i, { minAge })}
                />
                <NumberField
                  label="Removal (%)"
                  min={1}
                  max={last ? 100 : 99}
                  disabled={last}
                  value={s.removePercent}
                  onValueChange={(removePercent) => update(i, { removePercent })}
                />
                {!last && (
                  <NumberField
                    label="Years to next"
                    min={1}
                    max={200}
                    value={s.delay}
                    onValueChange={(delay) => update(i, { delay })}
                  />
                )}
              </div>
              <p className={s.reason ? 'text-xs text-warning' : 'text-xs text-muted-foreground'}>
                {s.reason ?? (s.age === null ? 'Age unknown' : 'Age ' + s.age)}
                {s.removed !== null && ` · ${s.removed.toFixed(1)} m³/ha removed`}
              </p>
            </InsetBox>
          )
        })}
        <Button
          variant="outline"
          size="sm"
          disabled={stages.length >= MAX_TREATMENTS}
          onClick={() =>
            setStages([
              ...stages.slice(0, -1),
              { name: 'Partial cut', delay: 10, minAge: 0, removePercent: 25 },
              stages[stages.length - 1],
            ])
          }
        >
          <Plus /> Add partial cut
        </Button>
      </div>
      {entry.treatments && (
        <Button variant="outline" size="sm" onClick={() => save(entry.year)}>
          Remove package and keep the {entry.year} cut
        </Button>
      )}
    </DialogShell>
  )
}
