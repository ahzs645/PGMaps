import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Crosshair, Database, LayoutGrid, SlidersHorizontal } from 'lucide-react'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { defineTableSource, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { Button } from '@/components/ui/button'
import { MapLoader } from '@/components/ui/map-loader'
import { MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { fetchJson } from '@/lib/fetchJson'
import type { ProjectLinkedMapsWorkspaceDef, ProjectPackage } from '@/lib/projectPackages'
import {
  format,
  prepareAtlas,
  selectedIndices,
  withDatasets,
  type AtlasData,
  type AtlasModel,
  type Tract,
} from '../../../standalone/atlas/src/model'
import { DatasetDialog } from './DatasetDialog'
import { LinkedGrid, type GridHandle } from './LinkedGrid'
import { createAreaCursor } from './linkedAreas'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { MapKey, LegendPlacementField, type LegendPlacement } from '@/components/ui/map-key'
import { legendProps } from '../../../standalone/atlas/src/drawing'
import { lightAtlas } from './atlasTheme'

type ProjectInfo = Pick<ProjectPackage, 'title' | 'region' | 'links'> & { backLabel?: string }
type Props = { config: ProjectLinkedMapsWorkspaceDef; project: ProjectInfo; onBack: () => void }

export default function ProjectLinkedMaps({ config, project, onBack }: Props) {
  const [model, setModel] = useState<AtlasModel>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetchJson<AtlasData>(config.data, signal)
      .then((data) => {
        if (!signal.aborted) setModel(prepareAtlas({ ...data, initial: config.initial }))
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [config.data, config.initial, retry])
  if (failed)
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3 bg-background p-4 text-center"
        role="alert"
      >
        <p>Map data is unavailable.</p>
        <Button
          type="button"
          size="field"
          touchSize="default"
          onClick={() => {
            setFailed(false)
            setRetry((n) => n + 1)
          }}
        >
          Try again
        </Button>
        <ProjectBackButton onBack={onBack} />
      </div>
    )
  return model ? (
    <LinkedMaps model={model} project={project} onBack={onBack} />
  ) : (
    <MapLoader label="Loading linked maps" />
  )
}

function AreaReadout({
  cursor,
  model,
  index,
}: {
  cursor: ReturnType<typeof createAreaCursor>
  model: AtlasModel
  index?: number
}) {
  const area = useSyncExternalStore(cursor.subscribe, cursor.read)
  return index === undefined
    ? model.areaLabel + ' ' + (area?.name ?? '—')
    : format(model.metrics[index], area?.values[index] ?? null)
}

export function LinkedMaps({
  model: source,
  project,
  onBack,
}: {
  model: AtlasModel
  project: ProjectInfo
  onBack: () => void
}) {
  const { resolvedTheme } = useTheme()
  const model = useMemo(() => (resolvedTheme === 'light' ? lightAtlas(source) : source), [resolvedTheme, source])
  const [placement, setPlacement] = useState<LegendPlacement>('map')
  const [params, setParams] = useSearchParams()
  const query = params.get('datasets')
  const selected = useMemo(() => {
    if (!query) return model.defaults
    try {
      return selectedIndices(model.metrics, query.split(','))
    } catch {
      return model.defaults
    }
  }, [query, model])
  const [cursor] = useState(() => createAreaCursor(model.findTract(model.startPoint)))
  const [picker, setPicker] = useState(false)
  const tableState = useMapTableState({ url: false })
  const area = useSyncExternalStore(cursor.subscribe, () => (tableState.activeId || picker ? cursor.read() : undefined))
  const grid = useRef<GridHandle>(null)
  const [width, setWidth] = useState(322)
  const sources = useMemo(
    () => [
      defineTableSource<Tract>({
        id: 'areas',
        label: project.title,
        shape: 'fill',
        rows: model.tracts,
        getRowId: (row) => row.id,
        columns: [
          textColumn<Tract>('area', model.areaLabel, (row) => row.name),
          ...selected.map((index) => {
            const metric = model.metrics[index]
            return numberColumn<Tract>(metric.id, metric.title, (row) => row.values[index], {
              format: (value) => format(metric, value),
              exportHeader:
                metric.title +
                (metric.unit === 'percent'
                  ? ' (%)'
                  : metric.unit === 'money'
                    ? ' ($)'
                    : metric.unit === 'density'
                      ? ' (per km²)'
                      : ''),
            })
          }),
        ],
        exportFileName: project.title,
      }),
    ],
    [selected, model, project.title],
  )
  const table = useMapTable({
    sources,
    state: tableState,
    url: false,
    inlineButton: true,
    selectedRowId: area?.id ?? null,
    flyOnSelect: false,
    onSelectRow: (row: Tract) => grid.current?.select(row),
  })
  const location = <AreaReadout model={model} cursor={cursor} />
  const choose = () => setPicker(true)
  const apply = (next: number[]) => {
    grid.current?.resetLayout()
    setParams(
      withDatasets(
        new URLSearchParams(window.location.search),
        next.map((i) => model.metrics[i].id),
        model.initial,
      ),
      { replace: true },
    )
    setPicker(false)
  }
  const sidebar = (
    <MapSidebarShell
      title={project.title}
      subtitle={project.region + ' · ' + model.period}
      titleClassName="whitespace-normal text-base leading-5"
      density="compact"
      back={<ProjectBackButton onBack={onBack} label={project.backLabel} />}
    >
      <SidebarSection title="Compare maps" icon={LayoutGrid}>
        <p className="mb-3 text-xs leading-5 text-muted-foreground">
          Choose up to 16 datasets. Move the marker on any map to compare the same {model.areaName} across all of them.
        </p>
        <Button size="sm" variant="outline" className="w-full" onClick={choose}>
          <SlidersHorizontal />
          Edit datasets ({selected.length} of {model.metrics.length})
        </Button>
        <div className="mt-3">
          <LegendPlacementField value={placement} onChange={setPlacement} />
        </div>
      </SidebarSection>
      <SidebarSection title={location} icon={Crosshair} subtitle="Choose a measure to expand its map.">
        <div className="space-y-0.5">
          {selected.map((index) => {
            const m = model.metrics[index]
            return (
              <div key={m.id}>
                <Button
                  size="field"
                  variant="ghost"
                  title={m.detail}
                  aria-label={'Focus ' + m.title}
                  className="w-full justify-start gap-2 px-1.5 text-left"
                  onClick={() => grid.current?.focus(index)}
                >
                  <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: m.ramp[15] }} />
                  <span className="min-w-0 flex-1 truncate">{m.title}</span>
                  <span className="font-semibold tabular-nums">
                    <AreaReadout model={model} cursor={cursor} index={index} />
                  </span>
                </Button>
                {placement === 'sidebar' && (
                  <div className="px-1.5 pb-2">
                    <MapKey legend={{ title: m.title, items: [], scale: legendProps(m, false, false) }} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </SidebarSection>
      <SidebarSection title="About the data" icon={Database}>
        <div className="space-y-2 text-xs leading-5 text-muted-foreground">
          <p>{model.attribution}</p>
          <p>{model.limitations}</p>
          {project.links?.map((link) => (
            <ExternalLink key={link.href} href={link.href}>
              {link.label}
            </ExternalLink>
          ))}
        </div>
      </SidebarSection>
    </MapSidebarShell>
  )
  return (
    <div className="h-[100dvh] bg-background md:h-[calc(100dvh-3.5rem)]">
      <MapSectionLayout
        sidebar={sidebar}
        table={table}
        desktopSidebarWidth={width}
        onDesktopSidebarWidthChange={setWidth}
        mobileInitialSheetState="collapsed"
        mobileCollapsedVisibleHeight={68}
        mobilePeekTitle={project.title}
        mobilePeekSubtitle={
          <>
            {location} · {selected.length} {selected.length === 1 ? 'map' : 'maps'} · {model.period}
          </>
        }
      >
        <div className="flex h-full min-h-0 flex-col bg-background pb-[calc(68px+env(safe-area-inset-bottom))] pt-[var(--pgmaps-toolbar-top)] md:py-0">
          <LinkedGrid
            ref={grid}
            showLegends={placement === 'map'}
            model={model}
            selected={selected}
            choose={choose}
            table={table.button}
            onArea={cursor.move}
          />
        </div>
        {picker && (
          <DatasetDialog
            model={model}
            selection={selected}
            area={area}
            onClose={() => setPicker(false)}
            onApply={apply}
          />
        )}
      </MapSectionLayout>
    </div>
  )
}
