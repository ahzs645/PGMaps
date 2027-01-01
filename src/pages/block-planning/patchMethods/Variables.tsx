import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField, NumberField } from '@/components/ui/form-field'
import type { Rules, Stage } from './methods'

export function Variables({ rules: r, edit }: { rules: Rules; edit: (next: Partial<Rules>) => void }) {
  const stage = (i: number, part: Partial<Stage>) =>
    edit({ stages: r.stages.map((s, j) => (j === i ? { ...s, ...part } : s)) })
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {(['minAge', 'maxAge'] as const).map((key) => (
          <NumberField
            key={key}
            label={key === 'minAge' ? 'Minimum age (yr)' : 'Maximum age (yr)'}
            min={0}
            step={1}
            updateOn="commit"
            value={r[key]}
            onValueChange={(n) => edit({ [key]: n })}
          />
        ))}
      </div>
      <SelectField
        label="Disturbances"
        value={r.inputs}
        onValueChange={(inputs) => edit({ inputs: inputs as Rules['inputs'] })}
      >
        <option value="all">All recorded kinds</option>
        <option value="harvest">Harvests only</option>
        <option value="no-fire">All except fires</option>
      </SelectField>
      <SelectField
        label="How patches join"
        value={r.method}
        onValueChange={(method) => edit({ method: method as Rules['method'] })}
      >
        <option value="staged">Buffer, merge and shrink</option>
        <option value="touch">Touching or overlapping</option>
      </SelectField>
      {r.method === 'staged' && (
        <div className="space-y-2">
          <p className="text-2xs text-muted-foreground">
            Each stage uses the previous shapes. Both neighbours must qualify. The maximum gap is twice the buffer.
          </p>
          {r.stages.map((s, i) => (
            <fieldset className="grid min-w-0 grid-cols-[1.25fr_1fr_1fr_auto] items-end gap-1.5" key={i}>
              <legend className="mb-1 text-xs font-medium">
                Stage {i + 1} · up to {Number((s.buffer * 2).toFixed(4))} m apart
              </legend>
              <SelectField
                label="Size"
                value={s.test}
                onValueChange={(test) => stage(i, { test: test as Stage['test'] })}
              >
                <option value="below">Below</option>
                <option value="above">Above</option>
                <option value="all">Any</option>
              </SelectField>
              <NumberField
                label="Area (ha)"
                value={s.ha}
                disabled={s.test === 'all'}
                min={0}
                step={0.01}
                updateOn="commit"
                onValueChange={(ha) => stage(i, { ha })}
              />
              <NumberField
                label="Buffer (m)"
                value={s.buffer}
                min={0.01}
                step={0.01}
                updateOn="commit"
                onValueChange={(buffer) => stage(i, { buffer })}
              />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Remove stage ${i + 1}`}
                onClick={() => edit({ stages: r.stages.filter((_, j) => j !== i) })}
              >
                <Trash2 />
              </Button>
            </fieldset>
          ))}
          <Button
            variant="outline"
            size="xs"
            onClick={() => edit({ stages: [...r.stages, { test: 'all', ha: 0, buffer: 75 }] })}
          >
            <Plus />
            Add stage
          </Button>
        </div>
      )}
      <SelectField
        label="Area for eligibility and classification"
        value={r.size}
        onValueChange={(size) => edit({ size: size as Rules['size'] })}
      >
        <option value="envelope">Whole merged shape</option>
        <option value="young">Original young area</option>
      </SelectField>
      <SelectField
        label="Reporting classes"
        value={r.bands}
        onValueChange={(bands) => edit({ bands: bands as Rules['bands'] })}
      >
        <option value="order">Prince George · Table 7</option>
        <option value="custom">Custom · continuous ranges</option>
      </SelectField>
      {r.bands === 'custom' ? (
        <div className="grid grid-cols-3 gap-2">
          {r.breaks.map((v, i) => (
            <NumberField
              key={i}
              label={`Break ${i + 1} (ha)`}
              min={0.01}
              value={v}
              step={0.01}
              updateOn="commit"
              onValueChange={(n) => {
                const breaks: Rules['breaks'] = [...r.breaks]
                breaks[i] = n
                edit({ breaks })
              }}
            />
          ))}
        </div>
      ) : (
        <p className="text-2xs text-muted-foreground">
          The printed bands leave 50 to under 51 ha and over 100 to under 101 ha unclassified. These hectares stay in
          the total.
        </p>
      )}
    </div>
  )
}
