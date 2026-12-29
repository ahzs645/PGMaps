import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToolSection } from '@/components/ui/tool-section'
import { usePanelRead } from '@/lib/state/web/hooks'
import { BASELINE_SOURCE_LABELS, YOUNG_WINDOW_YEARS } from '../baselineImport'
import {
  addNearbyHistory,
  conflictWarning,
  historyOptions,
  nearbyHistorySummary,
  nearbyTarget,
  type NearbyTarget,
} from '../nearbyHistory'
import { nearbyReadAtom, type NearbyReadState } from '../state/baseline'
import type { StepProps } from './types'
import { localDayOf } from '@/lib/localDay'

const idle: NearbyReadState = { status: 'idle' }
type Props = Pick<StepProps, 'plan' | 'edit' | 'selectedBlock' | 'shown'>

export function NearbyHistory(props: Props) {
  const { plan, selectedBlock, shown } = props
  const target = nearbyTarget(plan, selectedBlock, shown.schedule)
  const summary = nearbyHistorySummary(plan)
  if (!target && !summary) return null
  return (
    <ToolSection title="Nearby disturbance history" defaultOpen summary={target ? 'Local screen' : 'Previous read'}>
      {summary && (
        <p className="text-xs text-muted-foreground" role="status">
          {summary}
        </p>
      )}
      {target && <Preview key={target.key} {...props} target={target} />}
    </ToolSection>
  )
}

function Preview({ plan, edit, selectedBlock, shown, target }: Props & { target: NearbyTarget }) {
  const { state, start, cancel } = usePanelRead(nearbyReadAtom, idle)
  const [margin, setMargin] = useState(2000)
  const [mode, setMode] = useState<keyof typeof historyOptions>('both')
  const reading = state.status === 'reading'
  const preview = state.status === 'preview' ? state.preview : null
  const stale =
    preview &&
    (preview.key !== target.key ||
      preview.original !== plan.baseline ||
      preview.record.sources !== mode ||
      preview.record.marginMetres !== margin)
  const limit = preview && plan.baseline.length + preview.rows.length > 50_000
  const readOn = localDayOf()
  const through = Math.min(target.first, Number(readOn.slice(0, 4)))
  return (
    <div className="space-y-2 text-xs" role="region" aria-label="Preview local disturbances">
      <p className="font-medium">{target.label}</p>
      <p className="text-muted-foreground">
        Search DataBC for {through - YOUNG_WINDOW_YEARS}–{through}. PGMaps sends a bounding box around the footprint and
        clips records to the chosen distance. No reporting unit is assigned.
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
        <SelectField
          label="Distance"
          disabled={reading}
          value={String(margin)}
          onValueChange={(v) => {
            cancel()
            setMargin(Number(v))
          }}
        >
          {[1000, 2000, 5000].map((m) => (
            <option key={m} value={m}>
              {m / 1000} km
            </option>
          ))}
        </SelectField>
        <SelectField
          label="History sources"
          disabled={reading}
          value={mode}
          onValueChange={(v) => {
            cancel()
            setMode(v as keyof typeof historyOptions)
          }}
        >
          {Object.entries(historyOptions).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      {reading && <InlineAlert loading>{state.progress}</InlineAlert>}
      {state.status === 'failed' && (
        <InlineAlert tone="error">{state.error} No changes made. Retry online or try one source at a time.</InlineAlert>
      )}
      {stale && <InlineAlert tone="warning">The plan changed. Preview again before adding history.</InlineAlert>}
      {preview && !stale && (
        <>
          <p className="font-medium">
            {preview.rows.length} new · {preview.record.duplicates} already present · {preview.record.omitted} undated
            or outside the dates
          </p>
          {preview.sources.map((source) => {
            const c = preview.counts[source]
            return (
              <p key={source}>
                {BASELINE_SOURCE_LABELS[source]} · {c.read} read · {c.outside} outside the search area · {c.noYear}{' '}
                without a usable year
              </p>
            )
          })}
          {preview.conflicts.length > 0 && (
            <InlineAlert tone="warning">
              {conflictWarning(preview.conflicts.length)} Check {preview.conflicts.slice(0, 3).join(', ')}
              {preview.conflicts.length > 3 ? ' and others.' : '.'}
            </InlineAlert>
          )}
          {preview.expansions.size > 0 && (
            <InlineAlert tone="info">
              {preview.expansions.size} previously clipped {preview.expansions.size === 1 ? 'boundary' : 'boundaries'}{' '}
              will expand. The wider footprints include all the original ground. Dates stay unchanged.
            </InlineAlert>
          )}
          {!preview.rows.length && !preview.expansions.size && (
            <p>No new mapped records. This does not establish that the area was undisturbed.</p>
          )}
          {preview.rows.length > 0 && (
            <details>
              <summary className="cursor-pointer">Review new records</summary>
              <ul className="mt-1 max-h-48 overflow-y-auto divide-y">
                {preview.rows.map((d, i) => (
                  <li key={i} className="py-1">
                    {d.name}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {preview.expansions.size > 0 && (
            <details>
              <summary className="cursor-pointer">Review expanded footprints</summary>
              <ul className="mt-1 max-h-48 overflow-y-auto divide-y">
                {Array.from(preview.expansions, ([id, row]) => (
                  <li key={id} className="py-1">
                    {row.name}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="text-muted-foreground">
            All schedules share this history. Edited records keep their original dates and boundaries. Patches may
            extend past the search area.
          </p>
          {limit && (
            <InlineAlert tone="warning">
              The result would exceed 50,000 baseline records. Try a smaller distance.
            </InlineAlert>
          )}
          {!limit && (
            <Button
              size="sm"
              onClick={() => {
                edit((p) => addNearbyHistory(p, selectedBlock, shown.schedule, preview))
                cancel()
              }}
            >
              {preview.expansions.size
                ? preview.rows.length
                  ? 'Add and expand baseline'
                  : 'Expand baseline'
                : preview.rows.length
                  ? 'Add to baseline'
                  : 'Keep read details'}
            </Button>
          )}
        </>
      )}
      {(!preview || stale) && !reading && (
        <Button size="sm" onClick={() => start({ target, mode, readOn, marginMetres: margin })}>
          Preview nearby history
        </Button>
      )}
      {(reading || (preview && !stale)) && (
        <Button className="ml-2" size="sm" variant="outline" onClick={cancel}>
          {reading ? 'Cancel read' : 'Discard preview'}
        </Button>
      )}
    </div>
  )
}
