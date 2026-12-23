import { useState } from 'react'
import { BookmarkPlus, RotateCcw } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToolSection, ToolDisclosure } from '@/components/ui/tool-section'
import { MethodScopeFields } from './MethodScope'
import { presets, readPresets, scopeNotice, validScope, scopeDescription, type MethodScope } from './methods'
import { Variables } from './Variables'
import { MethodResults } from './Results'
import type { PatchMethods } from './usePatchMethods'

export function MethodEditor({ methods: m, inline }: { methods: PatchMethods; inline: boolean }) {
  const [basis, setBasis] = useState<string>()
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const [pasted, setPasted] = useState('')
  const { plan, shown, options, base, choice, draft, stage, reference, trial, error, running, failed, answer } = m
  const source = presets[choice]
  const [metadata, setMetadata] = useState<MethodScope>()
  const scope = metadata ?? options[choice].scope ?? {}
  const scopeSummary = scopeDescription(scope)
  const scopeWarning = scopeNotice(scope, plan.area.district, shown.year)
  const refWarning = scopeNotice(options[base].scope, plan.area.district, shown.year)
  const invalidScope = !validScope(scope)
  const provenance = basis ?? options[choice].basis ?? source?.source ?? options[choice].name
  const preset = {
    name: name.trim() || (draft ? 'Custom method' : options[choice].name),
    rules: trial,
    basis: provenance,
    ...(scopeSummary ? { scope } : {}),
  }
  function clearFields() {
    setBasis(undefined)
    setMetadata(undefined)
    setName('')
    setNotice('')
    setPasted('')
  }
  function save() {
    if (!name.trim() || error || invalidScope) return
    if (options.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())) {
      setNotice('Choose a new name to keep both presets.')
      return
    }
    try {
      m.save(preset)
      clearFields()
      setNotice('Saved in this browser.')
    } catch {
      setNotice('This browser could not save the preset. Copy the rules to keep them.')
    }
  }
  function paste() {
    try {
      const value = JSON.parse(pasted)
      if (value.format !== 'pgmaps-patch-method/v1') throw Error()
      const [p] = readPresets([value])
      m.choose(choice, p.rules)
      setBasis(p.basis ?? p.name)
      setMetadata(p.scope ?? {})
      setName(p.name)
      setNotice('Rules loaded as a custom draft.')
    } catch {
      setNotice('Paste a valid patch method with increasing breaks and valid ages.')
    }
  }
  const items = options.map((p, i) => (
    <option key={i} value={String(i)}>
      {i >= presets.length ? 'My presets · ' : ''}
      {p.name}
      {p.scope?.district ? ' · ' + p.scope.district : ''}
    </option>
  ))
  const reset = (i: number) => {
    clearFields()
    m.choose(i)
  }
  return (
    <div data-testid="patch-methods" className="min-w-0 text-xs">
      <ToolSection
        title="Test the joining distance"
        help="Openings closer than the joining distance are one patch, never several, so a plan has one answer under its rules. This shows what a different distance or age would give, using the same blocks, schedule and year. It changes this preview only. Reviews, planning scores and exported assessments keep the planner’s rules."
        actions={
          <Button size="xs" variant="ghost" disabled={!draft && !stage} onClick={() => reset(choice)}>
            <RotateCcw />
            Reset
          </Button>
        }
      >
        <div className="space-y-2">
          <p className="font-medium">
            {plan.schedules.find((s) => s.id === shown.schedule)?.name} · {shown.year}
          </p>
          <SelectField label="Reference rules" value={String(base)} onValueChange={(v) => m.setBase(Number(v))}>
            {items}
          </SelectField>
          <SelectField label="Rules to test" value={String(choice)} onValueChange={(v) => reset(Number(v))}>
            {items}
          </SelectField>
          <p className="text-2xs leading-relaxed text-muted-foreground">
            {draft ? (
              <strong className="text-primary">Custom draft · Save a copy to reuse these rules.</strong>
            ) : source ? (
              <>
                {source.note}{' '}
                {source.url && (
                  <a href={source.url} target="_blank" rel="noreferrer" className="underline">
                    {source.source}
                  </a>
                )}
              </>
            ) : (
              options[choice].basis || 'Custom preset saved in this browser.'
            )}
          </p>
          {scopeSummary && <p className="text-2xs text-muted-foreground">{scopeSummary}</p>}
          {refWarning && <InlineAlert tone="warning">Reference · {refWarning}</InlineAlert>}
          {scopeWarning && <InlineAlert tone="warning">Test · {scopeWarning}</InlineAlert>}
          {trial.method === 'staged' && trial.stages.length > 1 && (
            <SelectField
              label="Preview test through"
              value={stage ? String(stage) : 'all'}
              onValueChange={(v) => {
                m.setThrough(v === 'all' ? null : Number(v))
                m.setView('trial')
              }}
            >
              <option value="all">All stages</option>
              {trial.stages.slice(0, -1).map((s, i) => (
                <option key={i} value={String(i + 1)}>
                  Stage {i + 1} · {s.buffer * 2} m
                </option>
              ))}
            </SelectField>
          )}
          {stage && (
            <p className="text-2xs text-warning">
              Preview stops after stage {stage}. Saving or copying keeps every stage.
            </p>
          )}
          <SegmentedControl
            label="Patch layer on map"
            value={m.side}
            onChange={m.setView}
            size="sm"
            options={[
              { value: 'reference', label: 'Reference' },
              { value: 'trial', label: 'Test' },
              { value: 'changes', label: 'Changed class', disabled: !m.canShowChanges },
            ]}
          />
          {plan.area.baselineRead &&
            plan.area.baselineRead.fromYear > shown.year - Math.max(reference.maxAge, trial.maxAge) && (
              <InlineAlert tone="warning">
                The baseline starts in {plan.area.baselineRead.fromYear}. Older eligible records may be missing.
              </InlineAlert>
            )}
          {(error || failed) && <InlineAlert tone="error">{error ?? failed}</InlineAlert>}
          {!answer && !error && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-muted-foreground">
                {running ? 'Grouping footprints…' : 'Large plans run on request.'}
              </span>
              <Button size="xs" onClick={m.runNow}>
                {running ? 'Cancel' : 'Run comparison'}
              </Button>
            </div>
          )}
          <ToolDisclosure label="Save or share rules">
            <FormField label="New preset name">
              <input
                className={FORM_INPUT_CLASS}
                maxLength={80}
                placeholder="Name this method"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setNotice('')
                }}
              />
            </FormField>
            <FormField label="Source or rationale">
              <input
                className={FORM_INPUT_CLASS}
                maxLength={400}
                value={provenance}
                onChange={(e) => setBasis(e.target.value)}
              />
            </FormField>
            <MethodScopeFields value={scope} onChange={setMetadata} district={plan.area.district} />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="xs" variant="outline" onClick={save} disabled={!!error || invalidScope || !name.trim()}>
                <BookmarkPlus />
                Save copy
              </Button>
              <CopyButton
                className={buttonVariants({ size: 'xs', variant: 'outline' })}
                disabled={!!error || invalidScope}
                text={JSON.stringify({ format: 'pgmaps-patch-method/v1', ...preset }, null, 2)}
              >
                Copy rules
              </CopyButton>
              {!source && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    try {
                      m.remove()
                      clearFields()
                    } catch {
                      setNotice('This browser could not remove the preset.')
                    }
                  }}
                >
                  Remove saved preset
                </Button>
              )}
            </div>
            <FormField label="Paste rules">
              <textarea
                className="w-full rounded-md border bg-background p-2"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
            </FormField>
            <Button size="xs" variant="secondary" disabled={!pasted.trim()} onClick={paste}>
              Load draft
            </Button>
            {notice && <p role="status">{notice}</p>}
          </ToolDisclosure>
        </div>
      </ToolSection>
      {inline && answer && (
        <ToolSection
          title="Comparison"
          summary={answer.before.number + ' → ' + answer.after.number + ' patches'}
          defaultOpen
        >
          <MethodResults methods={m} />
        </ToolSection>
      )}
      <ToolSection
        title="Distances and ages"
        summary={
          trial.minAge +
          '–' +
          trial.maxAge +
          ' yr · ' +
          (trial.method === 'touch'
            ? 'Touching'
            : [...new Set(trial.stages.map((s) => s.buffer * 2))].join(', ') + ' m')
        }
      >
        <Variables
          rules={trial}
          edit={(part) => {
            m.change(part)
            setNotice('')
          }}
        />
      </ToolSection>
    </div>
  )
}
