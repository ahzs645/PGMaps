import type { ReactNode } from 'react'
import { ArrowLeft, MapPin, Move, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import {
  CheckboxField,
  FORM_INPUT_CLASS,
  FormField,
  NullableNumberField,
  SelectField,
} from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { changeWords } from './PlanEditor'
import {
  editFeature,
  kindsDrawnAs,
  mapsForKind,
  mapsShowing,
  planChanges,
  planProblems,
  planTitle,
  removeFeature,
  revertFeature,
  sortOptions,
  type FeaturePatch,
} from './planDraft'
import { planKinds, shapeOf, type PlanFeature, type PlanKind } from './planLayers'
import { planMaps } from './planMaps'
import { roundabout } from './planOutline'
import { PlanPosition } from './PlanPosition'
import type { PlanActions } from './usePlanActions'

/** Everything about one feature of the plan. */
export default function PlanForm({
  actions,
  desk: { plan, file },
  feature,
  onMap,
}: {
  actions: PlanActions
  desk: NonNullable<PlanActions['desk']>
  feature: PlanFeature
  onMap: () => void
}) {
  const { act, choose, setTool } = actions
  const { id, kind, status, maps } = feature
  const changes = planChanges(file, plan)
  const change = changes.features.find((c) => c.id === id)
  const problems = planProblems({ features: change ? [change] : [], buildings: [] })
  const title = planTitle(feature)
  const shape = shapeOf(feature)
  const allowed = kindsDrawnAs(shape)
  const sorts = sortOptions(plan, kind)
  const set = (patch: FeaturePatch, field?: string) =>
    act({ edit: (now) => editFeature(now, id, patch), field: field && field + ' ' + id })
  const words = (field: 'name' | 'ref' | 'text', label: string, input?: ReactNode) => (
    <FormField label={label}>
      {input ?? (
        <input
          className={FORM_INPUT_CLASS}
          value={feature[field] ?? ''}
          onChange={(e) => set({ [field]: e.target.value }, field)}
        />
      )}
    </FormField>
  )
  return (
    <>
      <SidebarSection className="space-y-3">
        <TextButton onClick={() => choose()}>
          <ArrowLeft className="size-3.5" /> Back to the list
        </TextButton>
        <div>
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            {[feature.name && planKinds[kind].label, status === 'proposed' && 'Proposed', change && changeWords(change)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {problems.length > 0 && (
          <InlineAlert tone="info" title="To check">
            <ul className="space-y-1">
              {problems.map(({ message }) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </InlineAlert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              choose({ id }, roundabout(feature))
              onMap()
            }}
          >
            <MapPin /> Show on map
          </Button>
          {change?.was && (
            <Button size="sm" variant="outline" onClick={() => act({ edit: (now) => revertFeature(now, file, id) })}>
              <Undo2 /> Put back
            </Button>
          )}
          <ConfirmRemoveButton
            label={'Remove ' + title}
            question="Remove this from the plan?"
            detail="Undo brings it back."
            onConfirm={() => {
              act({ edit: (now) => removeFeature(now, id) })
              choose()
            }}
          />
        </div>
      </SidebarSection>
      <SidebarSection title="What it is" className="space-y-3">
        <SelectField label="Kind" value={kind} onChange={(e) => set({ kind: e.target.value as PlanKind })}>
          {[...new Set(allowed.map((other) => planKinds[other].group))].map((group) => (
            <optgroup key={group} label={group}>
              {allowed
                .filter((other) => planKinds[other].group === group)
                .map((other) => (
                  <option key={other} value={other}>
                    {planKinds[other].label}
                  </option>
                ))}
            </optgroup>
          ))}
        </SelectField>
        {sorts.length > 0 && (
          <SelectField label="Sort" value={feature.sort ?? ''} onChange={(e) => set({ sort: e.target.value })}>
            <option value="">None</option>
            {sorts.map(({ id: value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        <SegmentedControl
          size="sm"
          label="Status"
          value={status}
          onChange={(value) => set({ status: value })}
          options={[
            { value: 'existing', label: 'Existing' },
            { value: 'proposed', label: 'Proposed' },
          ]}
        />
        {words('name', 'Name')}
        {words('ref', 'Number or letter')}
        {words(
          'text',
          'Text',
          <textarea
            rows={2}
            className={FORM_INPUT_CLASS}
            value={feature.text ?? ''}
            onChange={(e) => set({ text: e.target.value }, 'text')}
          />,
        )}
        {shape === 'point' && (
          <div className="grid grid-cols-2 gap-2">
            <NullableNumberField
              label="Circle, m"
              hint="From its middle to its edge. Empty for a plain mark."
              value={feature.radius ?? null}
              min={0}
              max={2000}
              step={1}
              precision={1}
              updateOn="commit"
              onValueChange={(value) => set({ radius: value ?? undefined })}
            />
            <NullableNumberField
              label="Direction, °"
              hint="Clockwise from north."
              value={feature.bearing ?? null}
              min={0}
              max={359}
              step={5}
              precision={1}
              updateOn="commit"
              onValueChange={(value) => set({ bearing: value ?? undefined })}
            />
          </div>
        )}
        {shape === 'line' && (
          <SelectField
            label="Arrows"
            value={feature.arrows ?? ''}
            onChange={(e) => set({ arrows: (e.target.value || undefined) as PlanFeature['arrows'] })}
          >
            <option value="">None</option>
            <option value="start">At its start</option>
            <option value="end">At its end</option>
            <option value="both">At both ends</option>
          </SelectField>
        )}
      </SidebarSection>
      <SidebarSection title="Maps that show it" className="space-y-2">
        <CheckboxField
          label="Every map with this kind"
          checked={!maps}
          onCheckedChange={(all) => set({ maps: all ? undefined : mapsShowing(feature).map((map) => map.id) })}
        />
        {maps ? (
          <div role="group" aria-label="Maps" className="space-y-1.5 border-l pl-3">
            {mapChoices(feature).map((map) => (
              <CheckboxField
                key={map.id}
                label={map.title}
                checked={maps.includes(map.id)}
                onCheckedChange={(on) =>
                  set({ maps: planMaps.map((m) => m.id).filter((m) => (m === map.id ? on : maps.includes(m))) })
                }
              />
            ))}
          </div>
        ) : (
          <p className="text-xs leading-5 text-muted-foreground">
            {mapsShowing(feature)
              .map((map) => map.title)
              .join(', ') || 'None.'}
          </p>
        )}
      </SidebarSection>
      <SidebarSection title="Where it is" className="space-y-3">
        <PlanPosition
          actions={actions}
          feature={feature}
          tap={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setTool((now) => ({ ...now, tap: 'move' }))
                onMap()
              }}
            >
              <Move /> Tap a new spot
            </Button>
          }
        />
      </SidebarSection>
    </>
  )
}

/** The maps that can show it, and any other that names it. */
function mapChoices(feature: PlanFeature) {
  const able = new Set(mapsForKind(feature))
  return planMaps.filter((map) => able.has(map) || feature.maps?.includes(map.id))
}
