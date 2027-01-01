import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ComparisonInfo } from './ComparisonInfo'
import { PatchClassChart, type Metric } from '../PatchClassChart'
import { CalculationTable } from '@/components/ui/calculation-results'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { StackedShareBar } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { ToolDisclosure, ToolSubsection } from '@/components/ui/tool-section'
import { bins } from '../../forest-patches/project'
import { CLASS_COLOURS, sizeLabel, UNCLASSIFIED_COLOUR } from '../colors'
import { footprintName } from '../plan'
import { bandsFor } from './methods'
import type { PatchMethods } from './usePatchMethods'

const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const ha = (n: number) => format.format(n) + ' ha'
const colour = [...bins.map((bin) => CLASS_COLOURS[bin]), UNCLASSIFIED_COLOUR]
export function MethodResults({ methods: m }: { methods: PatchMethods }) {
  const [metric, setMetric] = useState<Metric | 'table'>('share')
  const { answer: result, reference, trial, map, plan, stage } = m
  if (!result) {
    if (m.error || m.failed) return <InlineAlert tone="error">{m.error ?? m.failed}</InlineAlert>
    return m.running ? (
      <InlineAlert loading>Comparing the two methods…</InlineAlert>
    ) : (
      <InlineAlert tone="info">Use Run comparison in Compare to calculate the selected methods.</InlineAlert>
    )
  }
  const { before, after, changed } = result
  const beforeName = m.impact ? 'Without' : 'Reference'
  const afterName = m.impact ? 'With' : 'Test'
  const left = bandsFor(reference),
    right = bandsFor(trial)
  const equal = left.join() === right.join()
  const rows = right.map((label, i) => ({ label, prior: left[i], a: before.totals[i], b: after.totals[i], i }))
  // Different class breaks need distinct column headings, even if a chart was selected before the edit.
  const view = equal ? metric : 'table'
  function values(data: typeof before) {
    if (view === 'count') return data.counts
    if (view === 'area') return data.totals
    return data.totals.map((n) => (data.total ? (n * 100) / data.total : null))
  }
  const areaShare = (n: number, total: number) =>
    total ? `${format.format(n)} · ${((100 * n) / total).toFixed(1)}%` : '—'
  const selected = map.selected?.properties
  const valueClassName = '[@container(min-width:24rem)]:text-base'
  const name = m.side === 'changes' ? 'Area' : 'Patch'
  const size = (band: number) => sizeLabel(band, map.labels[band])
  return (
    <div className="min-w-0 space-y-3 text-xs" data-testid="patch-method-results" aria-live="polite">
      <StatGroup
        aria-label="Patch comparison"
        className="[container-type:inline-size]"
        variant="tiles"
        size="sm"
        columns={3}
        items={[
          { label: 'Patches', valueClassName, value: before.number + ' → ' + after.number },
          {
            label: m.impact ? 'Young area added' : 'Young forest',
            value: ha(result.added ?? after.total),
            valueClassName,
            wrapLabel: true,
            note: m.impact
              ? undefined
              : ha(after.total) === ha(before.total)
                ? undefined
                : `Reference · ${ha(before.total)}`,
          },
          {
            label: m.impact ? 'Existing area reclassified' : 'Changed class',
            valueClassName,
            value: changed === null ? '—' : ha(changed),
            tone: 'primary',
            wrapLabel: true,
          },
        ]}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium" data-testid="impact-totals">
          Young forest · {ha(before.total)} → {ha(after.total)}
        </p>
        <ComparisonInfo methods={m} />
      </div>
      {changed === null && (
        <p>
          The {result.same ? 'class definitions' : 'eligible footprints'} differ. Compare each distribution separately.
        </p>
      )}
      {equal && (
        <SegmentedControl<Metric | 'table'>
          size="sm"
          label="Patch distribution"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'share', label: 'Share' },
            { value: 'area', label: 'Area' },
            { value: 'count', label: 'Count' },
            { value: 'table', label: 'Table' },
          ]}
        />
      )}
      {view === 'table' ? (
        <>
          {[
            { label: beforeName, name: m.options[m.base].name, data: before, labels: left },
            {
              label: stage ? 'Test · stage ' + stage : afterName,
              name: m.impact ? m.options[m.base].name : m.draft ? 'Custom draft' : m.options[m.choice].name,
              data: after,
              labels: right,
            },
          ].map(({ label, name, data, labels }) => (
            <FigureMenu
              key={label}
              className="space-y-1"
              build={() =>
                plots.categories(
                  label + ' distribution',
                  'ha',
                  labels,
                  [{ name: 'Area', values: data.totals, colors: colour }],
                  true,
                )
              }
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="min-w-0 truncate" title={name}>
                  <strong>{label}</strong> · {name}
                </span>
                <span className="shrink-0 tabular-nums">
                  {data.number} {data.number === 1 ? 'patch' : 'patches'}
                </span>
              </div>

              <StackedShareBar
                aria-label={label + ' distribution'}
                total={data.total}
                segments={data.totals.map((n, i) => ({
                  key: String(i),
                  value: n,
                  color: colour[i],
                  title: labels[i] + ' · ' + ha(n),
                }))}
              />
            </FigureMenu>
          ))}
          <CalculationTable
            caption="Hectares and share of young forest"
            rows={rows}
            rowKey={(row) => row.i}
            columns={[
              {
                label: equal ? 'Patch size' : 'Reference size',
                render: (r) => (
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: colour[r.i] }} />
                    {sizeLabel(r.i, r.prior)}
                  </span>
                ),
              },
              { label: beforeName, render: (r) => areaShare(r.a, before.total) },
              ...(equal ? [] : [{ label: 'Test size', render: (r: (typeof rows)[number]) => r.label }]),
              { label: afterName, render: (r) => areaShare(r.b, after.total) },
              ...(equal
                ? [
                    {
                      label: 'Δ ha',
                      render: (r: (typeof rows)[number]) => format.format(Math.abs(r.b - r.a) < 0.005 ? 0 : r.b - r.a),
                    },
                  ]
                : []),
            ]}
          />
          {m.impact &&
            rows
              .filter((r) => r.b > 0 && Math.abs(r.b - r.a) > 0.00001)
              .map((r) => (
                <p key={r.i}>
                  {r.label} · {ha(r.b)} ÷ {ha(after.total)} = {((100 * r.b) / after.total).toFixed(1)}%
                </p>
              ))}
        </>
      ) : (
        <PatchClassChart
          label={
            {
              share: 'Share of young forest by patch size',
              area: 'Young hectares by patch size',
              count: 'Patch count by size',
            }[view]
          }
          labels={right}
          metric={view}
          series={[
            { name: beforeName, values: values(before) },
            { name: stage ? 'Test · stage ' + stage : afterName, values: values(after) },
          ]}
        />
      )}
      {(!before.total || !after.total) && (
        <p className="text-muted-foreground">
          {!before.total && !after.total
            ? 'No young forest in this period.'
            : 'No young forest in the ' + (!before.total ? beforeName : afterName) + ' result.'}
        </p>
      )}
      {m.impact && result.changes.length > 0 && (
        <CalculationTable
          caption="Existing young ground reassigned"
          rows={rows.flatMap((from) =>
            rows.flatMap((to) => {
              const ha = result.changes.reduce(
                (sum, p) => sum + (p.properties.from === from.i && p.properties.band === to.i ? p.properties.ha : 0),
                0,
              )
              return ha ? [{ from: from.label, to: to.label, ha }] : []
            }),
          )}
          rowKey={(r) => r.from + '-' + r.to}
          columns={[
            { label: 'From', render: (r) => r.from },
            { label: 'To', render: (r) => r.to },
            { label: 'Area', render: (r) => ha(r.ha) },
          ]}
        />
      )}
      <ToolSubsection title={map.title + ' on the map'}>
        {map.features?.length ? (
          <>
            <SelectField
              label={m.side === 'changes' ? 'Area that changed' : 'Patch'}
              value={String(selected?.id ?? '')}
              onValueChange={(id) => map.select(Number(id))}
            >
              <option value="">Select on the map or in this list</option>
              {map.features.map(({ properties: p }) => (
                <option key={p.id} value={String(p.id)}>
                  {name} {p.id} · {size(p.band)} · {ha(p.ha)} counted
                </option>
              ))}
            </SelectField>
            {selected && (
              <div className="space-y-1" data-testid="method-selection">
                <p className="font-medium">
                  {selected.from !== undefined ? left[selected.from] + ' → ' : ''}
                  {size(selected.band)} · {ha(selected.ha)} counted{' '}
                  {m.impact && selected.from !== undefined ? null : <> · {ha(selected.whole)} for size</>}
                </p>
                <p className="max-h-20 overflow-auto break-words text-muted-foreground">
                  {m.side !== 'changes' &&
                    (selected.ids.length > 1 ? 'Openings joined as one patch: ' : 'One opening: ')}
                  {selected.ids.map((id) => footprintName(plan, id)).join(' · ')}
                </p>
              </div>
            )}
          </>
        ) : (
          <p>{m.side === 'changes' ? 'No young forest changed class.' : 'No patches in this period.'}</p>
        )}
      </ToolSubsection>
      {/* The wrapper keeps the pane's own spacing above the fold. */}
      <div>
        <ToolDisclosure
          label="How the openings join"
          summary={after.number ? `Largest patch ${ha(after.largest)}` : undefined}
          help={`Openings closer than the joining distance count as one patch. Each figure is how many groups are left after that distance is applied.${
            plan.area.unit && plan.area.patchExtent !== 'clipped' ? ' Neighbours outside the unit are included.' : ''
          }`}
        >
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {after.trace.map((step, i) => (
              <div key={i}>
                <div className="text-2xs text-muted-foreground">{step.label}</div>
                <strong>{step.count}</strong>
              </div>
            ))}
          </div>
          <p className="text-2xs text-muted-foreground">Largest patch · {after.number ? ha(after.largest) : '—'}</p>
        </ToolDisclosure>
      </div>
    </div>
  )
}
