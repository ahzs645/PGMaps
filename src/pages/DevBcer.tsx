import { useSearchParams } from 'react-router-dom'
import { BarChart3, Building2, ExternalLink, Flame, Layers, MapPinned } from 'lucide-react'
import { DashboardPanel, TabbedDashboard } from '@/components/ui/dashboard-workspace'
import { TabBar } from '@/components/ui/tab-bar'
import { BCER_VIEWER_URL } from '@/lib/bcer/data'
import { loadBcer, loadWells, useBcerResource } from '@/lib/bcer/load'
import type { BcerSourceMeta } from '@/lib/bcer/types'
import { DashboardView } from './dev-bcer/DashboardView'
import { DimensionView } from './dev-bcer/DimensionView'
import { useBcerNav, useGasUnit, type BcerView } from './dev-bcer/nav'
import { OperatorsView } from './dev-bcer/OperatorsView'
import { WellsView } from './dev-bcer/WellsView'

const VIEWS = [
  { value: 'wells', label: 'Wells', icon: MapPinned },
  { value: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { value: 'operators', label: 'Operators', icon: Building2 },
  { value: 'areas', label: 'Areas', icon: Layers },
  { value: 'formations', label: 'Formations', icon: Flame },
] as const satisfies ReadonlyArray<{ value: BcerView; label: string; icon: unknown }>

function numberParam(value: string | null): number | null {
  if (value == null || value.trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * The BCER Data Viewer inside PGMaps: every oil and gas well the BC Energy Regulator reports,
 * with the viewer's search, well records, dashboard, operator, area and formation profiles.
 * Data is the viewer's own static export, read live (`src/lib/bcer/`).
 */
export default function DevBcer() {
  const [params] = useSearchParams()
  const view: BcerView = VIEWS.find((item) => item.value === params.get('view'))?.value ?? 'wells'
  const nav = useBcerNav()
  const [unit, setUnit] = useGasUnit()
  const wells = useBcerResource('wells', loadWells)
  const meta = useBcerResource('meta', () => loadBcer<BcerSourceMeta>('meta'))
  const panel = (value: BcerView) => ({
    id: `bcer-explorer-panel-${value}`,
    'aria-labelledby': `bcer-explorer-tab-${value}`,
    hidden: view !== value,
  })

  return (
    <TabbedDashboard
      title="BCER well explorer"
      tabs={
        <TabBar
          value={view}
          options={VIEWS}
          onChange={(next) => nav.view(next)}
          label="BCER well explorer"
          idPrefix="bcer-explorer"
          variant="underline"
          className="min-w-0 max-w-full flex-wrap border-b-0"
        />
      }
      aside={
        <a
          href={BCER_VIEWER_URL}
          target="_blank"
          rel="noreferrer"
          title={`BC Energy Regulator well data${meta.data?.dataCurrentTo ? `, current to ${meta.data.dataCurrentTo}` : ''}. Open the BCER Data Viewer.`}
          className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
        >
          {meta.data?.dataCurrentTo ? `BCER · ${meta.data.dataCurrentTo}` : 'BCER Data Viewer'}
          <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      }
    >
      <DashboardPanel {...panel('wells')}>
        {view === 'wells' && (
          <WellsView
            wells={wells.data ?? []}
            loading={wells.loading}
            error={wells.error}
            retry={wells.retry}
            selectedWa={numberParam(params.get('well'))}
            nav={nav}
            unit={unit}
            onUnitChange={setUnit}
            dataCurrentTo={meta.data?.dataCurrentTo}
          />
        )}
      </DashboardPanel>
      <DashboardPanel {...panel('dashboard')}>
        {view === 'dashboard' && <DashboardView nav={nav} unit={unit} onUnitChange={setUnit} />}
      </DashboardPanel>
      <DashboardPanel {...panel('operators')}>
        {view === 'operators' && (
          <OperatorsView
            wells={wells.data ?? []}
            wellsLoading={wells.loading}
            operatorId={numberParam(params.get('operator'))}
            nav={nav}
          />
        )}
      </DashboardPanel>
      <DashboardPanel {...panel('areas')}>
        {view === 'areas' && (
          <DimensionView
            kind="area"
            code={numberParam(params.get('area'))}
            nav={nav}
            unit={unit}
            onUnitChange={setUnit}
          />
        )}
      </DashboardPanel>
      <DashboardPanel {...panel('formations')}>
        {view === 'formations' && (
          <DimensionView
            kind="formation"
            code={numberParam(params.get('formation'))}
            nav={nav}
            unit={unit}
            onUnitChange={setUnit}
          />
        )}
      </DashboardPanel>
    </TabbedDashboard>
  )
}
