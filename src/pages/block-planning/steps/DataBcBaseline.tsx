import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useState } from 'react'
import { DownloadCloud, Upload } from 'lucide-react'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { FileButton } from '@/components/ui/file-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToolSection } from '@/components/ui/tool-section'
import {
  BASELINE_MARGIN_METRES,
  BASELINE_SOURCE_LABELS,
  YOUNG_WINDOW_YEARS,
  fromSource,
  type BaselineSource,
} from '../baselineImport'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { DISTRICT_CODES, ORDER_UNITS_CATALOGUE } from '../orderUnits'
import { setArea } from '../edits'
import { PLAN_FILE_ACCEPT } from '../fileTypes'
import { orderBoundaryInfo } from '../plan'
import { baselineReadAtom, type BaselineReadState } from '../state/baseline'
import { ReadyUnitOffer } from '../ReadyUnitOffer'
import type { StepProps } from './types'

const ha = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
/** The Board's earlier year: reading from it lets the plan be checked against the published figures. */
const BOARD_YEAR = 2015
const IDLE: BaselineReadState = { status: 'idle' }

/**
 * The reporting unit's boundary, read from the order's own polygons on DataBC or loaded from a file,
 * and DataBC's past harvests and fires read round it.
 */
export function DataBcBaseline({ plan, edit, importFiles }: Pick<StepProps, 'plan' | 'edit' | 'importFiles'>) {
  const unit = plan.area.unit
  const [sources, setSources] = useState<BaselineSource[]>(['cutblocks', 'fires'])
  // The read is this section's: leaving it stops the worker, as Cancel does.
  const [run, ask] = useOwnedRun(baselineReadAtom)
  const read: BaselineReadState = Option.getOrElse(AsyncResult.value(run), () => IDLE)
  const earliestYear = Math.min(plan.area.startYear, BOARD_YEAR)

  const busy = read.status === 'reading' || read.status === 'unit'
  const whole = plan.area.patchExtent !== 'clipped'
  const marginKm = BASELINE_MARGIN_METRES / 1000
  const area = unit ? ha.format(blockAreaHa(unit.geometry)) + ' ha' : ''
  const order = orderBoundaryInfo(plan.area)
  const orderHasUnit = Boolean(DISTRICT_CODES[plan.area.district] && plan.area.ndu)

  function readUnit() {
    const readOn = new Date().toISOString().slice(0, 10)
    ask({ kind: 'unit', district: plan.area.district, ndu: plan.area.ndu, readOn })
  }

  function start() {
    if (!unit) return
    const readOn = new Date().toISOString().slice(0, 10)
    const marginMetres = whole ? BASELINE_MARGIN_METRES : 0
    ask({ kind: 'baseline', unit: unit.geometry, sources, earliestYear, readOn, marginMetres })
  }
  const cancel = () => ask(Atom.Reset)

  const fromDataBc = plan.baseline.filter((d) => fromSource(d, 'cutblocks') || fromSource(d, 'fires')).length
  const summary = unit && fromDataBc ? area + ' · ' + fromDataBc.toLocaleString() + ' records' : area
  return (
    <ToolSection
      title="Unit boundary and DataBC"
      help={
        <span className="space-y-2">
          <span className="block">
            Use the order boundary for Objective C or load your own. Whole patches are measured up to {marginKm} km
            beyond the boundary. Only young forest inside counts. Clipped patches are measured inside only.
          </span>
          <span className="block">
            DataBC supplies consolidated cutblocks and historical fire perimeters. Cutblocks already include RESULTS
            openings. A large unit can hold thousands: the read takes minutes and the patches much longer. The{' '}
            {YOUNG_WINDOW_YEARS}-year lookback starts before {earliestYear}
            {earliestYear === BOARD_YEAR ? ' for comparison with the Board’s figures' : ''}.
          </span>
          <span className="block" data-testid="block-planning-offline-note">
            Read online once to use the data offline in this browser. A new read replaces the selected DataBC sources
            and preserves drawn and imported records. Save the plan file for a separate copy.
          </span>
          {unit && <span className="block [overflow-wrap:anywhere]">Source · {unit.source}</span>}
        </span>
      }
      summary={order?.warning ? <span className="text-warning">Boundary mismatch</span> : summary || 'No boundary'}
      defaultOpen
    >
      <ReadyUnitOffer plan={plan} />
      {unit ? (
        <div className="flex items-start gap-3 text-xs" data-testid="block-planning-unit">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-medium [overflow-wrap:anywhere]">{order?.name ?? unit.source}</p>
            <p className="text-muted-foreground">
              {area}
              {order && (
                <>
                  {' '}
                  ·{' '}
                  <a className="underline" href={ORDER_UNITS_CATALOGUE} target="_blank" rel="noreferrer">
                    {order.polygons} {order.polygons === '1' ? 'polygon' : 'polygons'}
                  </a>{' '}
                  · {order.readOn}
                </>
              )}
            </p>
            {read.status === 'unit-read' && read.unit.unitIdents.length > 0 && (
              <p className="text-2xs text-muted-foreground" data-testid="block-planning-order-unit">
                Landscape units {read.unit.unitIdents.join(', ')}
              </p>
            )}
          </div>
          <TextButton
            className="shrink-0 whitespace-nowrap"
            disabled={busy}
            onClick={() => {
              cancel()
              edit((p) => setArea(p, { unit: undefined }))
            }}
          >
            Remove
          </TextButton>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!orderHasUnit || busy}
            title={orderHasUnit ? undefined : 'Choose the historic forest district and sub-unit first.'}
            onClick={readUnit}
          >
            <DownloadCloud className="size-3.5" />
            Read the order’s unit
          </Button>
          <FileButton
            size="sm"
            variant="outline"
            label="Load a unit boundary"
            disabled={busy}
            accept={PLAN_FILE_ACCEPT}
            multiple
            onFiles={(files) => importFiles('unit', files)}
          >
            <Upload className="size-3.5" />
            Load a boundary
          </FileButton>
        </div>
      )}
      {unit && (
        <>
          {order?.warning && <InlineAlert tone="warning">{order.warning}</InlineAlert>}
          <SelectField
            label="Patches at the boundary"
            disabled={busy}
            value={whole ? 'whole' : 'clipped'}
            onValueChange={(v) => edit((p) => setArea(p, { patchExtent: v === 'clipped' ? 'clipped' : undefined }))}
          >
            <option value="whole">Whole patches, counted inside</option>
            <option value="clipped">Clipped at the boundary</option>
          </SelectField>
          <fieldset className="min-w-0 space-y-1">
            <legend className="text-2xs text-muted-foreground">
              DataBC from {earliestYear - YOUNG_WINDOW_YEARS} · {whole ? marginKm + ' km buffer' : 'Inside unit only'}
            </legend>
            {plan.area.nearbyRead && (
              <p className="text-xs text-muted-foreground">
                The unit read replaces earlier DataBC records from the checked sources, including local reads. Drawn and
                imported records stay.
              </p>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {(['cutblocks', 'fires'] as const).map((s) => (
                <CheckboxField
                  key={s}
                  label={s === 'cutblocks' ? 'Cutblocks' : 'Fire perimeters'}
                  disabled={busy}
                  checked={sources.includes(s)}
                  onCheckedChange={(on) =>
                    setSources((current) => (on ? [...current, s] : current.filter((x) => x !== s)))
                  }
                />
              ))}
            </div>
          </fieldset>
        </>
      )}
      {busy ? (
        <div className="flex items-center gap-2">
          <InlineAlert className="min-w-0 flex-1" loading>
            {read.progress}
          </InlineAlert>
          <Button className="shrink-0" size="sm" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        </div>
      ) : (
        unit && (
          <Button size="sm" disabled={!sources.length} onClick={start}>
            <DownloadCloud className="size-3.5" />
            Read past disturbances
          </Button>
        )
      )}
      {read.status === 'failed' && <InlineAlert tone="error">{read.error}</InlineAlert>}
      {read.status === 'done' && (
        <ul className="space-y-0.5 text-xs" data-testid="block-planning-databc-read">
          {(Object.keys(read.result.counts) as BaselineSource[])
            .filter((s) => read.result.counts[s].read > 0 || sources.includes(s))
            .map((s) => {
              const c = read.result.counts[s]
              return (
                <li key={s}>
                  <span className="font-medium">{BASELINE_SOURCE_LABELS[s]}:</span> {c.kept.toLocaleString()} kept of{' '}
                  {c.read.toLocaleString()} read
                  {c.outside ? ` · ${c.outside.toLocaleString()} outside the unit` : ''}
                  {c.noYear ? ` · ${c.noYear.toLocaleString()} without a year, left out` : ''}
                </li>
              )
            })}
          <li className="text-muted-foreground">
            Read {read.result.readOn}, years from {read.result.fromYear}
            {read.result.marginMetres ? `, ${read.result.marginMetres / 1000} km past the unit` : ''}.
          </li>
        </ul>
      )}
    </ToolSection>
  )
}
