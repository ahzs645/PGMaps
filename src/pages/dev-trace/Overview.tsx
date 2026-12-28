import { ShareDonut } from '@/components/ui/share-donut'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useState } from 'react'
import { ArrowRight, ChevronRight, FileCheck2, FileWarning, ArrowLeftRight, Route, MapPin } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import {
  MetricSummary,
  MetricSummaryLayout,
  type MetricSummaryControls,
  type MetricSummaryItem,
} from '@/components/ui/metric-summary'
import { TilePane, TiledWorkspace, tilePaneKey } from '@/components/ui/tiled-workspace'
import { useLanguage } from './language'
import {
  colors,
  difference,
  documented,
  materials,
  pickupStatus,
  setClaim,
  plan,
  planned,
  review,
  sum,
  totals,
  type Material,
  type Project,
} from './model'
import { TraceMap, type MapMode } from './TraceMap'
import { MaterialLabel, type Actions } from './shared'

export function useMetrics(p: Project, optimize = true): MetricSummaryItem[] {
  const { t, weight, price, num } = useLanguage()
  const rows = totals(p)
  const complete = p.batches.filter(documented).length
  const route = plan(p, optimize)
  const stops = planned(p)
  return [
    {
      key: 'stops',
      label: t('Planned pickups', 'Coletas previstas'),
      value: String(stops.length),
      note: p.vehicles.filter((v) => v.enabled).length + t(' vehicles enabled', ' veículos ativos'),
    },
    {
      key: 'load',
      label: t('Estimated load', 'Carga estimada'),
      value: weight(sum(rows.map((r) => r.planned))),
      note: t('Across planned pickups', 'Das coletas previstas'),
    },
    {
      key: 'received',
      label: t('Received weight', 'Peso recebido'),
      value: weight(rows.every((r) => r.received === null) ? null : sum(rows.map((r) => r.received ?? 0))),
      note: p.batches.filter((b) => b.received).length + t(' weighed batches', ' lotes pesados'),
    },
    {
      key: 'receipts',
      label: t('Receipt coverage', 'Comprovantes'),
      value: Math.round((100 * complete) / p.batches.length) + '%',
      note: complete + ' / ' + p.batches.length + t(' documented', ' registrados'),
    },
    {
      key: 'review',
      label: t('Needs review', 'Para revisar'),
      value: String(p.batches.filter(review).length),
      note: t('Missing records or differences', 'Registros incompletos ou divergentes'),
    },
    {
      key: 'distance',
      label: t('Estimated distance', 'Distância estimada'),
      value: num(route.km, 1) + ' km',
      note: t('Across assigned stops', 'Pontos atribuídos'),
    },
    {
      key: 'cost',
      label: t('Estimated cost', 'Custo estimado'),
      value: price(route.cost),
      note: price(p.settings.costPerKm) + '/km',
    },
  ]
}

function MaterialMix({
  p,
  filter,
  onFilter,
}: {
  p: Project
  filter: Material | null
  onFilter: (m: Material | null) => void
}) {
  const { t, material, num } = useLanguage()
  const [metric, setMetric] = useState<'planned' | 'received'>('planned')
  const rows = totals(p)
  return (
    <TilePane
      title={t('Material mix', 'Materiais')}
      cornerKey="trace-mix"
      window={{}}
      actions={
        <StyledSelect
          className="w-28"
          aria-label={t('Weight basis', 'Base de peso')}
          value={metric}
          onChange={(e) => {
            setMetric(e.target.value as typeof metric)
            onFilter(null)
          }}
        >
          <option value="planned">{t('Planned', 'Previsto')}</option>
          <option value="received">{t('Received', 'Recebido')}</option>
        </StyledSelect>
      }
    >
      {() => (
        <ShareDonut<Material>
          items={rows.map((row) => ({
            id: row.material,
            label: material(row.material),
            value: row[metric],
            color: colors[row.material],
          }))}
          unit="kg"
          format={num}
          selected={filter}
          onChange={onFilter}
        />
      )}
    </TilePane>
  )
}

type Panel = 'map' | 'mix' | 'list'
type OverviewProps = Actions & {
  summary: MetricSummaryControls
  metrics: MetricSummaryItem[]
  title: string
  settings: (key?: string) => void
}

export function Overview({ p, go, open, mode, setMode, optimize, metrics, summary, title, settings }: OverviewProps) {
  const { t, weight } = useLanguage()
  const small = useMediaQuery('(max-width: 999px), (max-height: 540px)')
  const [panel, setPanel] = useState<Panel>('map')
  const [expanded, setExpanded] = useState(false)
  const [list, setList] = useState<'upcoming' | 'review'>('upcoming')
  const [selected, setFilter] = useState<Material | null>(null)
  const filter = mode === 'routes' ? null : selected
  const stops = planned(p).filter((s) => !filter || s.material === filter)
  const attention = p.batches.filter(review).sort((a, b) => Number(documented(a)) - Number(documented(b)))
  const map = (
    <TraceMap
      detachable
      title={small ? t('Map', 'Mapa') : t('Collection map', 'Mapa de coletas')}
      mode={mode}
      optimize={optimize}
      filter={filter}
      project={p}
      onSelect={(id) => open({ kind: 'pickup', stop: p.stops.find((s) => s.id === id)! })}
      actions={
        <SegmentedControl<MapMode>
          label={t('Map view', 'Vista do mapa')}
          size="sm"
          value={mode}
          onChange={(v) => {
            setMode(v)
            if (v === 'routes') setFilter(null)
          }}
          options={[
            { value: 'flows', label: t('Flows', 'Fluxos'), icon: ArrowLeftRight },
            { value: 'routes', label: t('Routes', 'Rotas'), icon: Route },
            { value: 'points', label: t('Points', 'Pontos'), icon: MapPin },
          ]}
        />
      }
    />
  )
  const mix = (
    <MaterialMix
      p={p}
      filter={filter}
      onFilter={(value) => {
        setFilter(value)
        if (small && value) setPanel('map')
        if (mode === 'routes') setMode('flows')
      }}
    />
  )
  const upcoming = t('Upcoming pickups', 'Próximas coletas')
  const reviewTitle = t('Needs attention', 'Para revisar')
  const schedule = (
    <TilePane
      title={list === 'upcoming' ? upcoming : reviewTitle}
      cornerKey="trace-list"
      window={{}}
      actions={
        <div className="flex items-center gap-1">
          <button className="tr-link" onClick={() => go(list === 'upcoming' ? 'pickups' : 'evidence')}>
            {t('View all', 'Ver todas')} <ArrowRight />
          </button>
        </div>
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <SegmentedControl
            label={t('Records', 'Registros')}
            size="sm"
            value={list}
            onChange={setList}
            options={[
              { value: 'upcoming', label: t('Pickups', 'Coletas') + ' · ' + stops.length },
              { value: 'review', label: t('Review', 'Revisar') + ' · ' + attention.length },
            ]}
          />
          {list === 'upcoming' ? (
            <>
              <TableFrame fill className="tr-scroll">
                <EngineeringTable variant="text">
                  <thead>
                    <tr>
                      <ColumnHeader label={t('Pickup site', 'Local')} />
                      <ColumnHeader label="Material" />
                      <ColumnHeader label={t('Estimate', 'Estimativa')} />
                    </tr>
                  </thead>
                  <tbody>
                    {stops.map((s) => (
                      <tr key={s.id} onClick={() => open({ kind: 'pickup', stop: s })}>
                        <td>
                          <button>{s.name}</button>
                        </td>
                        <td>
                          <MaterialLabel value={s.material} />
                        </td>
                        <td>{weight(s.estimatedKg)}</td>
                      </tr>
                    ))}
                  </tbody>
                </EngineeringTable>
              </TableFrame>
              {!stops.length && (
                <p className="tr-pad">
                  {t('No planned pickups in this selection.', 'Nenhuma coleta prevista nesta seleção.')}
                </p>
              )}
            </>
          ) : (
            <div className="overflow-auto">
              {attention.map((b) => (
                <button key={b.id} className="tr-item" onClick={() => open({ kind: 'batch', batch: b })}>
                  <span className="tr-warn">
                    <FileWarning size={18} />
                  </span>
                  <span>
                    <b>{b.source}</b>
                    <small>
                      {documented(b)
                        ? weight(difference(b)) + t(' difference', ' de diferença')
                        : t('Receipt incomplete', 'Comprovante incompleto')}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
              {!attention.length && <p className="tr-pad">{t('All batches reviewed.', 'Todos os lotes revisados.')}</p>}
            </div>
          )}
        </div>
      )}
    </TilePane>
  )
  const labels = { map: t('Map', 'Mapa'), mix: t('Materials', 'Materiais'), list: t('Records', 'Registros') }
  const { preferences } = summary
  return (
    <MetricSummaryLayout
      placement={preferences.placement}
      small={small}
      bar={
        <SegmentedControl<Panel>
          label={t('View', 'Vista')}
          value={panel}
          onChange={setPanel}
          options={(['map', 'mix', 'list'] as const).map((value) => ({ value, label: labels[value] }))}
        />
      }
      resize={
        preferences.visible
          ? {
              storageKey: 'trace-summary-width',
              label: t('Resize summary', 'Largura do resumo'),
              controls: 'trace-summary',
            }
          : undefined
      }
      summary={
        preferences.visible && (
          <MetricSummary
            id="trace-summary"
            title={title}
            metrics={metrics}
            preferences={preferences}
            small={small}
            showHeading={small}
            compactToggle
            expanded={expanded}
            onExpand={() => setExpanded(!expanded)}
            onSettings={settings}
          />
        )
      }
    >
      <TiledWorkspace<Panel>
        columns={[
          { id: 'plan', label: labels.map, min: 320, size: 1.15, panes: [{ id: 'map', label: labels.map, min: 220 }] },
          {
            id: 'details',
            label: labels.list,
            min: 335,
            size: 1,
            panes: [
              { id: 'mix', label: labels.mix, min: 165, size: 0.88 },
              { id: 'list', label: labels.list, min: 168, size: 1 },
            ],
          },
        ]}
        contents={{ map, mix, list: schedule }}
        focusedPane={small ? panel : undefined}
        onFocusedPaneChange={setPanel}
        storageKey={(split) => tilePaneKey('trace', 'overview', split)}
      />
    </MetricSummaryLayout>
  )
}

export function Pickups({ p, open, update }: Actions) {
  const { t, weight, material } = useLanguage()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [status, setStatus] = useState<'all' | ReturnType<typeof pickupStatus>>('all')
  const sites = p.stops.filter(
    (s) =>
      (!filter || s.material === filter) &&
      (s.name + ' ' + s.neighborhood).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const matches = sites.filter((s) => status === 'all' || pickupStatus(p, s) === status)
  const labels = {
    all: t('All', 'Todas'),
    open: t('Open', 'Abertas'),
    claimed: t('Claimed', 'Assumidas'),
    recorded: t('Recorded', 'Registradas'),
  }
  const statuses = ['all', 'open', 'claimed', 'recorded'] as const
  return (
    <section className="tr-card">
      <div className="tr-heading">
        <h2>
          {t('Pickup schedule', 'Agenda de coletas')} · {matches.length}
        </h2>
        <div className="tr-inline">
          <input
            type="search"
            className="tr-input"
            placeholder={t('Search sites', 'Buscar locais')}
            aria-label={t('Search sites', 'Buscar locais')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <StyledSelect
            className="tr-input"
            aria-label="Material"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">{t('All materials', 'Todos os materiais')}</option>
            {materials.map((m) => (
              <option key={m} value={m}>
                {material(m)}
              </option>
            ))}
          </StyledSelect>
        </div>
      </div>
      <div className="tr-inline px-3 pb-3">
        <SegmentedControl
          label={t('Pickup status', 'Estado da coleta')}
          className="max-sm:grid max-sm:w-full max-sm:grid-cols-2"
          value={status}
          onChange={setStatus}
          fullWidth={false}
          options={statuses.map((value) => ({
            value,
            label:
              labels[value] +
              ' · ' +
              (value === 'all' ? sites.length : sites.filter((s) => pickupStatus(p, s) === value).length),
          }))}
        />
        <span className="tr-muted text-xs">
          {t(
            'Claims are saved in this browser. Check a site to plan its route.',
            'Coletas assumidas ficam neste navegador. Marque o local para incluí-lo na rota.',
          )}
        </span>
      </div>
      <TableFrame bordered={false} className="tr-scroll tr-pickups">
        <EngineeringTable variant="text">
          <thead>
            <tr>
              <ColumnHeader label={t('Plan', 'Incluir')} />
              <ColumnHeader label={t('Pickup site', 'Local')} />
              <ColumnHeader label="Material" />
              <ColumnHeader label={t('Estimate', 'Estimativa')} />
              <ColumnHeader label={t('Collector', 'Coleta')} />
              <ColumnHeader label={t('Action', 'Ação')} />
            </tr>
          </thead>
          <tbody>
            {matches.map((s) => {
              const b = p.batches.find((b) => b.stopId === s.id)
              const claim = s.claimed ? t('Release', 'Liberar') : t('Claim pickup', 'Assumir coleta')
              return (
                <tr key={s.id}>
                  <td>
                    {b ? (
                      <FileCheck2 size={17} />
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={s.name}
                        checked={s.selected}
                        onChange={() =>
                          update({ ...p, stops: p.stops.map((r) => (r === s ? { ...r, selected: !r.selected } : r)) })
                        }
                      />
                    )}
                  </td>
                  <td>
                    <b>{s.name}</b>
                    <small>{s.neighborhood}</small>
                  </td>
                  <td>
                    <MaterialLabel value={s.material} />
                  </td>
                  <td>{weight(s.estimatedKg)}</td>
                  <td>
                    <div className="flex flex-wrap items-center gap-2">
                      {s.independent ? t('Independent', 'Autônoma') : t('Co-op team', 'Cooperativa')}
                      {b ? (
                        <span className="tr-green">{labels.recorded}</span>
                      ) : (
                        <Button
                          variant={s.claimed ? 'secondary' : 'outline'}
                          size="sm"
                          aria-label={claim + ' · ' + s.name}
                          onClick={() => update(setClaim(p, s.id, !s.claimed))}
                        >
                          {s.claimed && labels.claimed + ' · '}
                          {claim}
                        </Button>
                      )}
                    </div>
                  </td>
                  <td>
                    <button
                      className="tr-link"
                      onClick={() => open(b ? { kind: 'batch', batch: b } : { kind: 'pickup', stop: s })}
                    >
                      {b ? t('View receipt', 'Ver registro') : t('Weigh in', 'Pesar')} <ChevronRight />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </EngineeringTable>
      </TableFrame>
      {!matches.length && <p className="tr-pad">{t('No pickups match.', 'Nenhum resultado.')}</p>}
      <p className="tr-pad tr-muted">
        {t(
          'Recording a receipt closes the pickup and moves it from the plan to the evidence register.',
          'Registrar a pesagem encerra a coleta, retira o local da rota e adiciona o registro aos comprovantes.',
        )}
      </p>
    </section>
  )
}
