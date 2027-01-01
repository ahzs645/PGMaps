import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField, FORM_INPUT_CLASS, NullableNumberField, NumberField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import { setStand } from '../edits'
import { YEAR_RANGE, type Block } from '../plan'
import { readStandText } from '../standDynamics'
import type { StepProps } from './types'

export function StandEditor({
  block,
  first,
  edit,
  close,
}: {
  block: Block
  first: number
  edit: StepProps['edit']
  close: () => void
}) {
  const [year, setYear] = useState(block.stand?.year ?? first)
  const [age, setAge] = useState<number | null>(block.stand?.age ?? null)
  const [source, setSource] = useState(block.stand?.source ?? '')
  const [curve, setCurve] = useState(block.stand?.curve.map((p) => `${p.age}, ${p.volume}`).join('\n') ?? '')
  const [history, setHistory] = useState(block.stand?.history.map((h) => `${h.year}, ${h.note}`).join('\n') ?? '')
  const [error, setError] = useState('')
  function save() {
    try {
      if (age === null) throw Error('Enter the observed stand age.')
      const stand = readStandText({ year, age, source }, curve, history)
      edit((p) => setStand(p, block.id, stand))
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the stand measurements.')
    }
  }
  return (
    <DialogShell
      title="Stand inventory"
      eyebrow={block.name}
      subtitle="Every schedule and shape of this block uses the same inventory."
      onClose={close}
      size="md"
      bodyClassName="space-y-4"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {block.stand && (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                if (window.confirm('Remove this inventory? Treatments with age requirements will be deferred.')) {
                  edit((p) => setStand(p, block.id, undefined))
                  close()
                }
              }}
            >
              Remove inventory
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button onClick={save}>Save inventory</Button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="Observation year"
          value={year}
          min={YEAR_RANGE[0]}
          max={YEAR_RANGE[1]}
          onValueChange={setYear}
        />
        <NullableNumberField label="Stand age (years)" value={age} min={0} max={2000} onValueChange={setAge} />
      </div>
      <FormField label="Inventory and curve source">
        <input
          className={FORM_INPUT_CLASS}
          value={source}
          maxLength={500}
          onChange={(e) => setSource(e.target.value)}
        />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          label="Yield curve · optional"
          description="Paste age and m³/ha per row. Use increasing ages and omit column headings."
        >
          <textarea
            className={cn(FORM_INPUT_CLASS, 'h-40 font-mono')}
            placeholder={'0, 0\n20, 18\n40, 108'}
            value={curve}
            onChange={(e) => setCurve(e.target.value)}
          />
        </FormField>
        <FormField
          label="Stand history · optional"
          description="Enter a year and note per row up to the observation year. Notes document earlier activities."
        >
          <textarea
            className={cn(FORM_INPUT_CLASS, 'h-40')}
            placeholder={'1985, Planted\n2001, Thinned'}
            value={history}
            onChange={(e) => setHistory(e.target.value)}
          />
        </FormField>
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </DialogShell>
  )
}
