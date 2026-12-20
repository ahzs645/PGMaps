import { useState } from 'react'
import { DisclosureCard } from '@/components/ui/disclosure'
import { SelectField } from '@/components/ui/form-field'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { DataTable } from '@/components/ui/table-frame'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { allocations, display, tsa, type MillData, type Site } from './cases'
import { FlowMap } from './FlowMap'

type Props = { site: Site; data: MillData }
export type { MillData } from './cases'

function Planning({ site, data }: Props) {
  const studies = Object.entries(data.regions.regions).map(([id, r]) => ({ id, name: r.name, ...r.tactical }))
  return (
    <DisclosureCard
      title={'Separate tactical plans · ' + studies[0].period}
      summary={
        'These plans use ' + display(studies[0].sample_blocks) + ' planning units per area and different destinations.'
      }
      contentClassName="space-y-2"
    >
      <DataTable
        compact
        rowHeaders
        label="Tactical plans"
        rows={studies}
        rowKey={(r) => r.id}
        isSelected={(r) => r.id === tsa[site]}
        csvFileName="FRESH-tactical.csv"
        word={false}
        columns={[
          { key: 'area', label: 'Area', value: (r) => r.name },
          { key: 'pool', label: 'Eligible units', value: (r) => r.eligible_pool },
          { key: 'sample', label: 'Sample', value: (r) => r.sample_blocks },
          { key: 'areaHa', label: 'Sample area', unit: 'ha', value: (r) => r.candidate_area_ha },
          { key: 'volume', label: 'Annual target', unit: 'm³', value: (r) => r.annual_target_m3 },
          { key: 'mills', label: 'Destinations', value: (r) => r.mills },
          { key: 'links', label: 'Connectors', unit: 'km', value: (r) => r.connector_km },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        Prince George uses live volume. Quesnel infers a live-conifer partition and excludes dead and deciduous-leading
        volume. Both defer constraints and use straight connectors between road networks. The portal provides summaries
        only, without unit polygons or assignments. Changing a destination in the transport model leaves these plans
        unchanged.
      </p>
    </DisclosureCard>
  )
}

function MillCase({ site, data }: Props) {
  const [closed, setClosed] = useState<string | null>(null)
  const area = tsa[site]
  const study = data.mills[area]
  const region = data.regions.regions[area]
  const result = study && allocations(study, closed)
  if (!result || !study.mills.length) return <p role="status">No mill allocation is available for this area.</p>
  const { base, model, rows } = result
  const excluded = rows.find((m) => m.id === closed)
  const tests = study.models.filter((m) => m.closed).sort((a, b) => b.change - a.change)
  const toggle = (id: string) => setClosed(id === closed ? null : id)
  const comparison = 'FRESH-' + area + '-' + (closed ?? 'base')
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{region.name} · Mill allocation</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep deliveries from each source fixed and see where wood moves if a mill cannot receive it.
          </p>
        </div>
        <SelectField
          label="Unavailable mill"
          fieldClassName="w-full sm:w-72"
          value={closed ?? 'base'}
          onValueChange={(id) => setClosed(id === 'base' ? null : id)}
        >
          <option value="base">None · baseline</option>
          {study.mills.map((m) => (
            <option key={m.id} value={m.id}>
              {m.city} · {m.id}
            </option>
          ))}
        </SelectField>
      </div>
      <StatGroup
        variant="tiles"
        columns={4}
        items={[
          { label: 'Fixed volume', value: display(model.volume) + ' m³', compact: true },
          { label: 'Weighted haul', value: display(model.mean_km, 1) + ' km', compact: true },
          { label: 'Roads and haul', value: '$' + display(model.cost), compact: true },
          {
            label: 'Cost change',
            value: (model.change > 0 ? '+' : '') + '$' + display(model.change || 0),
            compact: true,
          },
        ]}
      />
      {excluded && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm" role="status">
          <span>
            {excluded.id} received {display(excluded.original)} m³ in the baseline.{' '}
            {model.change > 0 && model.volume > 0
              ? 'Reallocation adds $' + display(model.change / model.volume, 2) + ' per m³ across all deliveries.'
              : 'Total cost is unchanged.'}
          </span>
          <TextButton onClick={() => setClosed(null)}>Restore baseline</TextButton>
        </div>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
          <h3 className="text-sm font-semibold">
            {study.points.length} supply points · {study.mills.length} destinations
          </h3>
          <FlowMap study={study} model={model} onToggle={toggle} />
        </section>
        <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
          <h3 className="text-sm font-semibold">Volume by destination</h3>
          <DataTable
            compact
            rowHeaders
            label="Volume by destination"
            rows={rows}
            rowKey={(r) => r.id}
            isSelected={(r) => r.id === closed}
            csvFileName={comparison + '-mills.csv'}
            word={false}
            maxHeight="max-h-96"
            columns={[
              {
                key: 'id',
                label: 'Toggle mill',
                value: (r) => r.id,
                render: (r) => (
                  <div>
                    <TextButton aria-pressed={r.id === closed} onClick={() => toggle(r.id)}>
                      {r.id}
                    </TextButton>
                    <div className="text-xs text-muted-foreground">{r.city}</div>
                  </div>
                ),
              },
              { key: 'base', label: 'Base', unit: 'm³', value: (r) => r.original, render: (r) => display(r.original) },
              {
                key: 'selected',
                label: 'Selected',
                unit: 'm³',
                value: (r) => r.received,
                render: (r) => display(r.received),
              },
              {
                key: 'delta',
                label: 'Change',
                unit: 'm³',
                value: (r) => r.delta,
                render: (r) => (r.delta >= 0.5 ? '+' : '') + display(Math.round(r.delta) || 0),
              },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            {study.mills.filter((m) => m.proxy).length} of {study.mills.length} mill matches use proxies. Locations,
            capacity and availability are model assumptions. Volumes are rounded independently.
          </p>
        </section>
      </div>
      <DisclosureCard
        title="Compare unavailable mills"
        summary={'Baseline cost of $' + display(base.cost) + ' · ' + tests.length + ' precomputed tests'}
        contentClassName="space-y-3"
      >
        <p className="text-xs text-muted-foreground">
          Added cost in Canadian dollars when each mill is unavailable. Select a row to inspect the allocation.
        </p>
        <ShareBars
          items={tests.map((m) => ({
            key: m.closed!,
            label: m.closed,
            values: [m.change],
            display: '$' + display(m.change || 0),
          }))}
          selectedKey={closed}
          onSelect={setClosed}
          max={Math.max(1, ...tests.map((m) => m.change))}
        />
      </DisclosureCard>
      <DisclosureCard
        title="Allocations and assumptions"
        summary={model.flows.length + ' point-to-mill flows · inspect distances or download CSV'}
        contentClassName="space-y-3"
      >
        <p className="text-sm text-muted-foreground">
          The sample represents regional supply weighted by area. Only baseline shipments are fixed, so some points have
          no allocation. These volumes cannot establish stand yield. Each solution minimizes haul, road construction and
          maintenance costs within mill capacities. It excludes harvesting and stumpage. Equal costs can yield different
          allocations.
        </p>
        <DataTable
          compact
          rowHeaders
          label="Mill allocations"
          rows={model.flows}
          rowKey={(r) => r.block + '-' + r.facility}
          empty="No flows in this scenario."
          csvFileName={comparison + '-allocations.csv'}
          word={false}
          maxHeight="max-h-72"
          columns={[
            { key: 'block', label: 'Point', value: (r) => r.block },
            { key: 'mill', label: 'Destination', value: (r) => r.facility },
            { key: 'volume', label: 'Volume', unit: 'm³', value: (r) => r.m3 },
            { key: 'distance', label: 'Distance', unit: 'km', value: (r) => r.km },
            { key: 'road', label: 'Potential road', unit: 'km', value: (r) => r.potential },
            { key: 'bridge', label: 'Bridge', unit: 'km', value: (r) => r.bridge },
            { key: 'cost', label: 'Cost', unit: '$/m³', value: (r) => r.cost },
          ]}
        />
      </DisclosureCard>
      <Planning site={site} data={data} />
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
        <ExternalLink href={region.sources.pairs}>Route pairs</ExternalLink>
        <ExternalLink href={data.regions.sources.industrial_method}>Sampling method</ExternalLink>
        <ExternalLink href={data.regions.sources.mill_matching}>Mill matching</ExternalLink>
        <ExternalLink href={data.regions.sources.boundaries}>TSA boundaries</ExternalLink>
        <ExternalLink href={region.sources.setup}>Tactical setup</ExternalLink>
        <ExternalLink href={data.regions.sources.withdrawal}>Withdrawn releases</ExternalLink>
      </div>
    </div>
  )
}

export function Mills(props: Props) {
  // Some mills appear in both studies. Start each area from its own baseline.
  return <MillCase key={props.site} {...props} />
}
