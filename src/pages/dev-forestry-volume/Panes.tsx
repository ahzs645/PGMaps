/**
 * The Estimates pane: the best available figure with why, every estimate with its definition, support
 * and what it leaves out, and pairs compared on the ground both cover. The Methods pane: every pathway
 * and its state for the area.
 */
import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { InlineAlert } from '@/components/ui/map-panels'
import { TableFrame } from '@/components/ui/table-frame'
import { DEFAULT_LOCALE } from '@/lib/format'
import { STATUS_LABELS } from '@/lib/forestry/timberVolume/methods'
import {
  estimateCoverage,
  estimateDensity,
  QUANTITY_LABELS,
  type VolumeEstimate,
} from '@/lib/forestry/timberVolume/types'
import { STATUS_TONES } from './Steps'
import type { TimberVolumeState } from './useTimberVolume'

const n0 = (v: number) => Math.round(v).toLocaleString(DEFAULT_LOCALE)
const n2 = (v: number) => v.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2, minimumFractionDigits: 2 })
const pct = (v: number) => `${Math.round(v * 100)}%`

const EVIDENCE_WORDS: Record<VolumeEstimate['evidence'], string> = {
  field: 'Field plots',
  inventory: 'Inventory',
  imported: 'Your layer',
  national: 'National map',
  scenario: 'Scenario',
}

function EstimateDetails({ e }: { e: VolumeEstimate }) {
  return (
    <div className="space-y-1 bg-muted/30 px-2 py-1.5 text-2xs">
      <p>
        <span className="text-muted-foreground">Definition: </span>
        {e.definition}
      </p>
      {e.excluded.length > 0 && (
        <ul className="list-disc pl-4">
          {e.excluded.map((x) => (
            <li key={x.label}>
              Left out: {x.label}, {n2(x.ha)} ha{x.m3 !== null && x.m3 > 0 ? ` recording ${n0(x.m3)} m³` : ''}
            </li>
          ))}
        </ul>
      )}
      {e.partial.map((p) => (
        <p key={p}>{p}</p>
      ))}
      {e.uncertainty && (
        <p>
          95% interval {n0(e.uncertainty.ci95[0])}–{n0(e.uncertainty.ci95[1])} m³ (standard error{' '}
          {n0(e.uncertainty.seM3)} m³, {e.uncertainty.n} plots), assuming {e.uncertainty.basis}.
        </p>
      )}
      {e.dates.length > 0 && <p className="text-muted-foreground">{e.dates.join(' · ')}</p>}
      <p className="text-muted-foreground">{e.source}</p>
    </div>
  )
}

export function EstimatesPane({ state }: { state: TimberVolumeState }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!state.area)
    return (
      <div className="space-y-2 p-3 text-xs text-muted-foreground" data-testid="timber-volume-estimates">
        <p>Import blocks, draw an area, or use the map view (step 1) to estimate its volume.</p>
        <p>
          Without an area, turn on <strong>Volume heat map</strong> to see inventory volume per hectare over the view,
          stand by stand: a scouting map, never a total.
        </p>
      </div>
    )
  const best = state.best
  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2 text-xs" data-testid="timber-volume-estimates">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="truncate font-semibold">{state.area.name}</h3>
        {state.estimates[0] && (
          <span className="shrink-0 text-muted-foreground">{n2(state.estimates[0].areaHa)} ha</span>
        )}
      </div>
      {state.vri.loading && (
        <InlineAlert loading>
          Reading the inventory from DataBC{state.vri.count ? `: ${state.vri.count} stands` : '…'}
        </InlineAlert>
      )}
      {state.vri.error && (
        <InlineAlert tone="error">
          <span>{state.vri.error}</span>
          <Button size="2xs" variant="outline" className="mt-1" onClick={state.vri.retry}>
            <RotateCcw className="size-3" />
            Retry
          </Button>
        </InlineAlert>
      )}
      {best && (
        <section
          className="rounded-md border border-success-border bg-success-surface p-2"
          data-testid="timber-volume-best"
        >
          <p className="text-2xs uppercase tracking-wide text-muted-foreground">Best available here</p>
          <p className="text-base font-semibold tabular-nums">
            {n0(best.estimate.totalM3!)} m³
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {n0(estimateDensity(best.estimate)!)} m³/ha over {n2(best.estimate.supportedHa)} ha
              {best.estimate.missingHa > 0.005 && ` · ${n2(best.estimate.missingHa)} ha with no value`}
              {best.estimate.excluded.length > 0 &&
                ` · ${n2(best.estimate.excluded.reduce((sum, x) => sum + x.ha, 0))} ha left out (${best.estimate.excluded
                  .map((x) => x.label.toLowerCase())
                  .join('; ')})`}
            </span>
          </p>
          <p>{best.reason}</p>
          <p className="text-2xs text-muted-foreground">
            {QUANTITY_LABELS[best.estimate.quantity]}: {best.estimate.definition}
          </p>
        </section>
      )}
      {!best && state.estimates.some((e) => e.totalM3 !== null) && (
        <InlineAlert tone="warning">
          No estimate of {QUANTITY_LABELS[state.target].toLowerCase()} covers this area, so none is called best.
        </InlineAlert>
      )}
      {state.setAside.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4 text-2xs text-muted-foreground" data-testid="timber-volume-set-aside">
          {state.setAside.map((r) => (
            <li key={r}>{r}.</li>
          ))}
        </ul>
      )}
      {state.estimates.length > 0 && (
        <TableFrame>
          <EngineeringTable variant="text" className="table-fixed" aria-label="Volume estimates">
            <thead>
              <tr>
                <ColumnHeader label="Method" className="w-[38%] text-left" />
                <ColumnHeader label="m³" className="text-right" />
                <ColumnHeader label="m³/ha" className="text-right" />
                <ColumnHeader label="Covers" className="text-right" />
              </tr>
            </thead>
            <tbody>
              {state.estimates.map((e) => {
                const key = `${e.methodId}|${e.label}`
                const density = estimateDensity(e)
                return (
                  <Fragment key={key}>
                    <tr className="align-top">
                      <td>
                        <button
                          type="button"
                          className="flex w-full items-start gap-1 text-left"
                          aria-expanded={open === key}
                          onClick={() => setOpen(open === key ? null : key)}
                        >
                          {open === key ? (
                            <ChevronDown className="mt-0.5 size-3 shrink-0" />
                          ) : (
                            <ChevronRight className="mt-0.5 size-3 shrink-0" />
                          )}
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{e.label}</span>
                            <span className="block truncate text-2xs text-muted-foreground">
                              {EVIDENCE_WORDS[e.evidence]} · {QUANTITY_LABELS[e.quantity]}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="text-right tabular-nums">
                        {e.totalM3 === null ? 'none' : n0(e.totalM3)}
                        {e.uncertainty && (
                          <span className="block text-2xs text-muted-foreground">
                            ± {n0(e.uncertainty.ci95[1] - e.totalM3!)}
                          </span>
                        )}
                      </td>
                      <td className="text-right tabular-nums">{density === null ? '—' : n0(density)}</td>
                      <td className="text-right tabular-nums">
                        {pct(estimateCoverage(e))}
                        {e.partial.some((p) => /partial|stopped/.test(p)) && (
                          <span className="block text-2xs text-warning">partial</span>
                        )}
                      </td>
                    </tr>
                    {open === key && (
                      <tr>
                        <td colSpan={4}>
                          <EstimateDetails e={e} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </EngineeringTable>
        </TableFrame>
      )}
      {state.comparisons.length > 0 && (
        <section className="space-y-1" data-testid="timber-volume-common">
          <h4 className="font-semibold">On the ground both cover</h4>
          {state.comparisons.map(({ estimate, common }) =>
            common.ha > 0 ? (
              <p key={estimate.label}>
                {n2(common.ha)} ha: VRI {n0(common.polygonM3 / common.ha)} m³/ha · {estimate.label}{' '}
                {n0(common.rasterM3 / common.ha)} m³/ha ({common.rasterM3 >= common.polygonM3 ? '+' : '−'}
                {pct(Math.abs(common.rasterM3 - common.polygonM3) / common.polygonM3)}).
                {estimate.quantity !== 'net-inventory' && (
                  <span className="text-muted-foreground">
                    {' '}
                    Different quantities ({QUANTITY_LABELS[estimate.quantity].toLowerCase()} against net inventory): the
                    gap is partly definition.
                  </span>
                )}
              </p>
            ) : (
              <p key={estimate.label} className="text-muted-foreground">
                {estimate.label} and VRI share no ground with values.
              </p>
            ),
          )}
        </section>
      )}
      <p className="text-2xs text-muted-foreground">
        Inventory and model estimates, not a cruise. Agreement between two of them is a consistency check, not a
        validation: that needs independent field measurements.
      </p>
    </div>
  )
}

export function MethodsPane({ state }: { state: TimberVolumeState }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-2 text-xs" data-testid="timber-volume-methods">
      <TableFrame>
        <EngineeringTable variant="text" className="table-fixed" aria-label="Volume pathways">
          <tbody>
            {state.states.map(({ method, status }) => (
              <tr key={method.id} className="align-top">
                <td>
                  <a className="font-medium hover:underline" href={method.page} target="_blank" rel="noreferrer">
                    {method.name}
                  </a>
                  <span className="block text-2xs text-muted-foreground">{method.needs}</span>
                </td>
                <td className="w-36 text-right">
                  <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
    </div>
  )
}
