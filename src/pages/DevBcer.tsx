import { useSearchParams } from 'react-router-dom'
import { BarChart3, Building2, ExternalLink, Flame, Layers, MapPinned } from 'lucide-react'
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
    role: 'tabpanel',
    id: `bcer-explorer-panel-${value}`,
    'aria-labelledby': `bcer-explorer-tab-${value}`,
    hidden: view !== value,
  })

  return (
    <div className="flex min-h-full flex-col bg-background pt-[var(--pgmaps-toolbar-top)] md:pt-3">
      <div className="pgmaps-toolbar-inset flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <TabBar
          value={view}
          options={VIEWS}
          onChange={(next) => nav.view(next)}
          label="BCER well explorer"
          idPrefix="bcer-explorer"
          variant="underline"
          className="min-w-0 max-w-full flex-wrap"
        />
        <p className="pb-2 text-xs text-muted-foreground">
          BC Energy Regulator well data{meta.data?.dataCurrentTo ? `, current to ${meta.data.dataCurrentTo}` : ''} ·{' '}
          <a
            href={BCER_VIEWER_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
          >
            BCER Data Viewer
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </p>
      </div>
      <div {...panel('wells')}>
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
      </div>
      <div {...panel('dashboard')}>
        {view === 'dashboard' && <DashboardView nav={nav} unit={unit} onUnitChange={setUnit} />}
      </div>
      <div {...panel('operators')}>
        {view === 'operators' && (
          <OperatorsView
            wells={wells.data ?? []}
            wellsLoading={wells.loading}
            operatorId={numberParam(params.get('operator'))}
            nav={nav}
          />
        )}
      </div>
      <div {...panel('areas')}>
        {view === 'areas' && <DimensionView kind="area" code={numberParam(params.get('area'))} nav={nav} unit={unit} />}
      </div>
      <div {...panel('formations')}>
        {view === 'formations' && (
          <DimensionView kind="formation" code={numberParam(params.get('formation'))} nav={nav} unit={unit} />
        )}
      </div>
    </div>
  )
}
