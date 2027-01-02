import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useIsMobile } from '@/hooks/useIsMobile'
import { inertProps } from '@/lib/inertProps'
import { cn } from '@/lib/utils'
import forestUrl from '../../forestry.generated.json?url'
import { useInventoryData } from '../../inventory/useInventoryData'
import { NAZKO, type Cloud } from '../cloud'
import { sampledSurface } from '../overview/location/site'
import { isRevelstoke } from '../overview/related/surveys'
import type { LocalSurvey } from '../surveyFile'
import { isSquare } from '../usePlot'
import {
  canopyCells,
  catalogPlots,
  FILE_PLOTS,
  matchesPlot,
  sortPlots,
  type MapCell,
  SURVEYS,
  type PlotOrder,
  type XY,
} from './catalogData'
import { LocalCard, PlotCard } from './PlotCard'
import { NO_PLOT_FILTERS, PlotList, type PlotFilters } from './PlotList'
import { PlotMap } from './PlotMap'
import { intersects, plotPlaces, type Bounds } from './plotPlaces'

export interface PlotFinderProps {
  cloud: Cloud
  survey?: LocalSurvey
  /** The plots that can be opened now. Published ones that need a file are listed as such. */
  plots: readonly string[]
  select: (id: string) => void
  onClose: () => void
  /** Opens the survey file picker. The finder closes first, so the workspace's progress is visible. */
  attach?: () => void
}

const NO_CELLS: MapCell[] = []

/** One bundled aggregate layer. Browsing never decodes the other point clouds. */
function useCanopy(source?: string) {
  const [loaded, setLoaded] = useState<{ source: string; cells: MapCell[] } | null>(null)
  useEffect(() => {
    if (!source) return
    const abort = new AbortController()
    fetch(forestUrl, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw Error('Canopy grid unavailable')
        return canopyCells(await response.json(), source)
      })
      .then((cells) => {
        if (!abort.signal.aborted) setLoaded({ source, cells })
      })
      .catch(() => {
        if (!abort.signal.aborted) setLoaded({ source, cells: NO_CELLS })
      })
    return () => abort.abort()
  }, [source])
  return loaded && loaded.source === source ? loaded.cells : NO_CELLS
}

function Finder({ cloud, survey, plots: ids, select, onClose, attach }: PlotFinderProps) {
  const local = !!cloud.local || cloud.id === 'local'
  const phone = useIsMobile()
  const { data, error, retry } = useInventoryData(
    /^\d+-\d+$/.test(cloud.id) && !local && !isSquare(cloud.id) ? cloud.source : undefined,
  )
  const cells = useCanopy(data?.source_sha256)
  const plots = useMemo(
    () => catalogPlots([...new Set([...ids.filter((id) => id !== 'local'), ...FILE_PLOTS])], cloud, data),
    [ids, cloud, data],
  )
  const places = useMemo(() => plotPlaces(plots), [plots])
  const surface = useMemo(() => (!local && isRevelstoke(cloud.id) ? sampledSurface(cloud) : null), [cloud, local])
  const tiles = useMemo(
    () =>
      cloud.id === NAZKO
        ? (cloud.tiles?.map(({ fm }) => ({ x: fm.tile_xmin, y: fm.tile_ymin, value: fm.zq90 })) ?? NO_CELLS)
        : NO_CELLS,
    [cloud],
  )
  const [filters, setFilters] = useState<PlotFilters>(NO_PLOT_FILTERS)
  const [order, setOrder] = useState<PlotOrder>(local ? 'name' : 'distance')
  const [selection, setSelection] = useState<{ id: string } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [bounds, setBounds] = useState<Bounds | null>(null)
  const [view, setView] = useState<'map' | 'list'>('map')
  const { query, survey: group, model, ranges, inMap } = filters

  const matches = useMemo(
    () =>
      sortPlots(
        plots.filter((p) => (!group || p.survey === group) && matchesPlot(p, query, model, ranges)),
        order,
      ),
    [plots, group, query, model, ranges, order],
  )
  const shown = useMemo(() => places.filter((place) => matches.some((p) => p.id === place.id)), [places, matches])
  const results =
    inMap && bounds
      ? matches.filter((p) => shown.some((place) => place.id === p.id && intersects(place.bounds, bounds)))
      : matches
  const localText = (cloud.label + ' local file').toLowerCase()
  const localRow =
    local &&
    !group &&
    !model &&
    !inMap &&
    !ranges.from &&
    !ranges.through &&
    !ranges.points &&
    query
      .toLowerCase()
      .split(/\s+/)
      .every((word) => localText.includes(word))
  // A square of the survey tile is not in the list. It gets its card and its outline while it is selected.
  const picked = selection && isSquare(selection.id) ? selection.id : null
  const square = useMemo(() => (picked ? catalogPlots([picked], cloud, null)[0] : undefined), [picked, cloud])
  const drawn = useMemo(
    () => (square && !places.some(({ id }) => id === square.id) ? [...places, ...plotPlaces([square])] : places),
    [square, places],
  )
  const marked = useMemo(
    () =>
      square ? [...shown.filter(({ id }) => id !== square.id), ...drawn.filter(({ id }) => id === square.id)] : shown,
    [square, drawn, shown],
  )
  const selected = matches.find((p) => p.id === selection?.id) ?? square
  const needsFile = useCallback((id: string) => !ids.includes(id) && !isSquare(id), [ids])
  const choose = useCallback((id: string) => {
    setSelection({ id })
    setView('map')
  }, [])
  const close = () => setSelection(null)
  const canopy = selected?.origin && selected.survey === 'pg' ? canopyAt(cells, selected.origin) : null
  const onList = view === 'list'
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b py-1.5 pl-3 pr-1.5">
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-sm font-semibold">Find plots</DialogTitle>
          <DialogDescription className="truncate text-[11px] text-muted-foreground max-md:sr-only">
            Choose a marker or a row for a 3D preview. Click anywhere else in the outlined survey to open 50 × 50 m
            there.
          </DialogDescription>
        </div>
        <SegmentedControl
          label="Finder view"
          size="sm"
          fullWidth={false}
          className="md:hidden"
          value={view}
          onChange={setView}
          options={[
            { value: 'map', label: 'Map' },
            { value: 'list', label: 'List' },
          ]}
        />
        <Button variant="ghost" size="icon-field" touchSize="default" aria-label="Close Find plots" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="relative flex min-h-0 flex-1">
        {/* On a phone the list covers the map, which keeps its size and camera underneath. */}
        <aside
          aria-label="Plot list"
          className={cn(
            'bg-background max-md:absolute max-md:inset-0 max-md:z-30 md:w-[320px] md:shrink-0 md:border-r',
            !onList && 'max-md:hidden',
          )}
        >
          <PlotList
            plots={plots}
            results={results}
            cloud={cloud}
            local={localRow}
            filters={filters}
            change={(next) => setFilters((f) => ({ ...f, ...next }))}
            order={order}
            setOrder={setOrder}
            selected={selection?.id ?? null}
            hover={hover}
            onHover={setHover}
            onSelect={choose}
            needsFile={needsFile}
            tiles={tiles}
            surface={surface}
            error={!!error}
            retry={retry}
          />
        </aside>
        <div className="relative min-w-0 flex-1 overflow-hidden" {...inertProps(phone && onList)}>
          <PlotMap
            places={drawn}
            shown={marked}
            currentId={local ? '' : cloud.id}
            selection={selected ? selection : null}
            hover={hover}
            onHover={setHover}
            onSelect={choose}
            onBounds={setBounds}
            cells={cells}
            inventory={data}
            needsFile={needsFile}
          />
          {selected && (
            <PlotCard
              key={selected.id}
              plot={selected}
              cloud={cloud}
              survey={survey}
              tiles={selected.id === NAZKO ? tiles : NO_CELLS}
              surface={selected.id === cloud.id ? surface : null}
              canopy={canopy}
              available={!needsFile(selected.id)}
              onOpen={() => select(selected.id)}
              onClose={close}
              attach={
                attach &&
                (() => {
                  onClose()
                  attach()
                })
              }
            />
          )}
          {local && selection?.id === 'local' && <LocalCard cloud={cloud} onClose={close} />}
        </div>
      </div>
    </>
  )
}

/** The 50 m forestry squares are offset from the cores, so this is the square under the core's centre. */
function canopyAt(cells: readonly MapCell[], [west, south]: XY) {
  const x = west + SURVEYS.pg.size / 2
  const y = south + SURVEYS.pg.size / 2
  return cells.find((cell) => x >= cell.x && x < cell.x + 50 && y >= cell.y && y < cell.y + 50)?.value ?? null
}

/** The scene stays mounted behind this dialog. Opening it shows published plots only and loads no points. */
export function PlotFinder(props: PlotFinderProps) {
  const trigger = useRef<HTMLElement | null>(null)
  const content = useRef<HTMLDivElement>(null)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent
        ref={content}
        elevated
        variant="sheet"
        showClose={false}
        className="h-dvh max-h-dvh rounded-none bg-background outline-none workspace-sm:h-[94dvh] workspace-sm:max-w-[100rem] workspace-sm:rounded-2xl"
        onOpenAutoFocus={(e) => {
          trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          // Focus the dialog itself: the search box would raise a phone's keyboard.
          e.preventDefault()
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus()
        }}
        onEscapeKeyDown={(e) => {
          // The map's own menus close on Escape too, and are not dialog layers.
          if (content.current?.querySelector('[aria-haspopup="true"][aria-expanded="true"], [role="menu"]'))
            e.preventDefault()
        }}
        onCloseAutoFocus={(e) => {
          if (trigger.current?.isConnected) {
            e.preventDefault()
            trigger.current.focus({ preventScroll: true })
          }
        }}
      >
        <Finder {...props} />
      </DialogContent>
    </Dialog>
  )
}
