import { useEffect, useRef, type ReactNode } from 'react'
import { Box, Boxes, FileImage, Layers3, ListFilter, MoreHorizontal, Mountain, Ruler, SquareStack } from 'lucide-react'
import {
  LayerBranch,
  LayerEye,
  LayerListProvider,
  LayersHideAllButton,
  LayerSwitchGroup,
  layerQuietActionClass,
  layerRowActionClass,
  setLayersShown,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { ActionMenu } from '@/components/ui/action-menu'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { cn } from '@/lib/utils'
import { OcclusionRow } from './acquisition/OcclusionRow'
import { ScannerRow } from './acquisition/ScannerRow'
import { resolveRamp } from './attributes'
import { BasemapRow } from './basemap/BasemapRow'
import { SourceRow } from './columns/SourceRow'
import { supportsExtra } from './extras/extraCode'
import { RowFocus, useRowOpen, type LayerFocus } from './extras/rowFocus'
import type { SceneExtras } from './extras/useSceneExtras'
import { aboveHorizon, clearStackedSheet, rasterShown, referenceSheets, showRaster } from './layerActions'
import { FilterSettings, filterSummary, GridSettings, PointSettings } from './LayerSettings'
import { supportsOrthophoto } from './overview/location/orthophoto'
import { LocalImport, SheetControls } from './rasters/SheetControls'
import { colourRange, moveSheet, type Sheet } from './rasters/stack'
import type { TileActions } from './rasters/TileDetails'
import type { RasterStack } from './rasters/useRasterStack'
import { BranchRow } from './structure/BranchRow'
import type { SceneController } from './useScene'
import { num } from './viewState'

const kinds = [
  { kind: 'points', name: 'Points', icon: Box },
  { kind: 'voxels', name: 'Voxels', icon: Boxes },
  { kind: 'surface', name: 'Surface', icon: Mountain },
] as const
const iconClass = 'size-3.5 shrink-0 text-muted-foreground'

const swatch = (gradient: string) => (
  <span className="h-2.5 w-4 rounded-sm border border-foreground/10" style={{ background: gradient }} />
)

/**
 * The returns and the two grids made from them. One of them is styled at a time, so opening a row makes it that layer
 * and folds the others.
 */
function LayerKinds({ c }: { c: SceneController }) {
  const { s } = c
  const [open, setOpen] = useRowOpen(['points', 'voxels', 'surface'])
  return (
    <>
      {kinds.map(({ kind, name, icon: Icon }) => {
        const visible = c.shownKinds.includes(kind)
        const styled = s.mode === kind
        return (
          <li key={kind} data-scene-layer={kind} data-styled={styled || undefined}>
            <LayerBranch
              name={name}
              detail={visible && kind !== 'points' ? s.cell + ' m' : undefined}
              icon={<Icon className={iconClass} aria-hidden />}
              muted={!visible}
              open={open && styled}
              toggle={() => {
                if (open && styled) return setOpen(false)
                if (!styled) c.styleLayer(kind)
                setOpen(true)
              }}
              guide={false}
              actions={
                <LayerEye
                  visible={visible}
                  label={name.toLowerCase() + ' layer'}
                  onToggle={() => c.toggleLayer(kind)}
                />
              }
            >
              {open && styled ? kind === 'points' ? <PointSettings c={c} /> : <GridSettings c={c} /> : <></>}
            </LayerBranch>
          </li>
        )
      })}
    </>
  )
}

function FilterRow({ c, onSection }: { c: SceneController; onSection?: () => void }) {
  const [open, setOpen] = useRowOpen('filters')
  const active = filterSummary(c)
  return (
    <li data-scene-layer="filters">
      <LayerBranch
        name="Filter returns"
        title="Which returns the points, voxels and surface are made from"
        detail={active ?? undefined}
        icon={<ListFilter className={cn(iconClass, active && 'text-teal-700 dark:text-teal-300')} aria-hidden />}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
      >
        {open ? <FilterSettings c={c} onSection={onSection} /> : <></>}
      </LayerBranch>
    </li>
  )
}

function RasterRow({
  rasters,
  sheet,
  index,
  c,
  tileActions,
}: {
  rasters: RasterStack
  sheet: Sheet
  index: number
  c: SceneController
  tileActions?: TileActions
}) {
  const [open, setOpen] = useRowOpen(sheet.id === 'tiles' ? 'tiles' : [])
  const { sheets, products, frame } = rasters
  const range = colourRange(sheet)
  const visible = rasterShown(c, sheet)
  return (
    <li data-raster={sheet.id}>
      <LayerBranch
        name={sheet.label}
        title={sheet.label + ' · ' + sheet.reference}
        icon={
          <span className="flex w-5 shrink-0 items-center justify-center" aria-hidden>
            {swatch(range ? resolveRamp(range, sheet.ramp, sheet.reverse).gradient : 'transparent')}
          </span>
        }
        muted={!visible}
        open={open}
        toggle={() => {
          if (!open) rasters.select(sheet.id)
          setOpen(!open)
        }}
        guide={false}
        actions={
          <>
            {sheets.length > 1 && (
              <ActionMenu
                label={'Options for ' + sheet.label}
                width={220}
                trigger={<MoreHorizontal className="size-3.5" aria-hidden />}
                triggerTitle="Options"
                triggerClassName={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-md aria-expanded:opacity-100 touch:size-10',
                  layerRowActionClass,
                  layerQuietActionClass,
                )}
                items={[
                  {
                    id: 'only',
                    label: 'Show only this raster',
                    onSelect: () => {
                      clearStackedSheet(c)
                      rasters.select(sheet.id)
                      rasters.showOnly([sheet.id])
                    },
                  },
                  { type: 'separator', id: 'line' },
                  {
                    id: 'up',
                    label: 'Move up',
                    disabled: index === 0,
                    onSelect: () => rasters.setSheets((list) => moveSheet(list, index, -1)),
                  },
                  {
                    id: 'down',
                    label: 'Move down',
                    disabled: index === sheets.length - 1,
                    onSelect: () => rasters.setSheets((list) => moveSheet(list, index, 1)),
                  },
                ]}
              />
            )}
            <LayerEye visible={visible} label={sheet.label} onToggle={() => showRaster(c, rasters, sheet, !visible)} />
          </>
        }
      >
        {products && frame && (
          <div className="-ml-6 mb-2 rounded-md border bg-card">
            <SheetControls
              sheet={sheet}
              frame={frame}
              cloud={c.cloud}
              canopies={products.canopies}
              onChange={(patch) => rasters.update(sheet.id, patch)}
              onRemove={() => rasters.remove(sheet.id)}
              rasters={rasters}
              tileActions={tileActions}
            />
          </div>
        )}
      </LayerBranch>
    </li>
  )
}

function RasterGroup({
  c,
  rasters,
  tileActions,
}: {
  c: SceneController
  rasters: RasterStack
  tileActions?: TileActions
}) {
  const [open, setOpen] = useRowOpen(['rasters', 'tiles'])
  const { sheets, settings, frame, products } = rasters
  const shown = sheets.some((sheet) => rasterShown(c, sheet))
  const toggleAll = () => {
    if (shown) {
      clearStackedSheet(c)
      rasters.showOnly([])
    } else {
      aboveHorizon(c)
      rasters.showDefaults()
    }
  }
  return (
    <li data-layer-group="rasters">
      <LayerBranch
        name="Raster layers"
        title="Grids of this plot, stacked below the returns"
        icon={<SquareStack className={iconClass} aria-hidden />}
        open={open}
        toggle={() => setOpen(!open)}
        muted={!shown}
        actions={
          sheets.length > 0 && (
            <LayerEye
              visible={shown}
              label="every raster layer"
              title={shown ? 'Hide raster layers' : 'Show raster layers'}
              onToggle={toggleAll}
            />
          )
        }
      >
        {rasters.reading && <InlineAlert loading>Reading the terrain grid…</InlineAlert>}
        <ul>
          {sheets.map((sheet, index) => (
            <RasterRow key={sheet.id} {...{ c, rasters, sheet, index, tileActions }} />
          ))}
        </ul>
        {settings && frame && products && (
          <div className="space-y-2 py-2 pr-1 text-xs">
            <SegmentedControl
              label="Raster display"
              value={settings.mode}
              onChange={(mode) => rasters.configure({ mode })}
              size="sm"
              options={[
                { value: 'relief', label: 'Lit relief', icon: Mountain },
                { value: 'flat', label: 'Flat sheets', icon: Layers3 },
              ]}
            />
            <NumericRangeField
              label="Layer spacing"
              inputClassName="accent-teal-600"
              min={1}
              max={frame.width}
              value={settings.gap}
              unit="m"
              onChange={(gap) => rasters.configure({ gap })}
              disabled={!rasters.visible}
            />
            {settings.mode === 'relief' && (
              <NumericRangeField
                label="Relief scale"
                inputClassName="accent-teal-600"
                min={0.25}
                max={5}
                step={0.25}
                value={settings.gain}
                display={num(settings.gain, 2) + '×'}
                onChange={(gain) => rasters.configure({ gain })}
              />
            )}
            <ToggleRow
              label="Mark NoData in grey"
              tone="teal"
              active={settings.markMissing}
              onClick={() => rasters.configure({ markMissing: !settings.markMissing })}
            />
            <p className="text-[11px] leading-4 text-muted-foreground">
              Sheets are stacked below the returns with a gap for display. Each has its own vertical reference, and
              relief starts at its own minimum.
            </p>
            {rasters.warning && <InlineAlert tone="warning">{rasters.warning}</InlineAlert>}
            {rasters.gridWarning && <InlineAlert tone="warning">{rasters.gridWarning}</InlineAlert>}
            <LocalImport frame={frame} retained total={sheets.length} onAdd={rasters.add} />
            <p className="text-[11px] leading-4 text-muted-foreground">
              {frame.crs} · {num(c.cloud.ids.length - products.outside)} returns on this grid.
              {products.outside > 0 && ' ' + num(products.outside) + ' outside it.'} Empty cells stay unmeasured.
            </p>
          </div>
        )}
      </LayerBranch>
    </li>
  )
}

const noFocus = { row: null, request: 0 }

/** Every layer of the 3D scene in one list. A layer's own row is the only place that changes how it looks. */
export function LayersPanel({
  c,
  rasters,
  extras,
  focus = noFocus,
  tileActions,
  onSection,
  onClose,
  closeButton,
}: {
  c: SceneController
  /** Absent for a close-up, which has no raster grids of its own. */
  rasters?: RasterStack
  /** Layers that do not come from the returns. Absent for a close-up. */
  extras?: SceneExtras
  /** What can be done with a picked tile. */
  tileActions?: TileActions
  /** The row that a menu or a link asked for. */
  focus?: { row: LayerFocus | null; request: number }
  /** Opens the cross-section panel, where the host has one. */
  onSection?: () => void
  onClose: () => void
  closeButton: ReactNode
}) {
  const { s, cloud, patch } = c
  const list = useRef<HTMLDivElement>(null)
  // A menu turned a layer on further down the list. Bring its row and settings into view.
  useEffect(() => {
    if (!focus.row) return
    const row =
      focus.row === 'tiles' ? '[data-raster=tiles]' : focus.row === 'rasters' ? '[data-layer-group=rasters]' : null
    list.current?.querySelector(row ?? '[data-scene-layer=' + focus.row + ']')?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  const sheets = referenceSheets(c, rasters)
  const guides: MapLayerSwitch[] = [
    {
      key: 'hull',
      name: 'Convex hull of loaded returns',
      description: 'The outline of the loaded sample. It is not a legal boundary.',
      visible: s.hull,
      alone: true,
      onVisibleChange: (hull) => patch({ hull }),
    },
    {
      key: 'grid',
      name: '10 m grid',
      description: 'Lines every 10 m at the base of the plot',
      visible: s.grid,
      onVisibleChange: (grid) => patch({ grid }),
    },
  ]
  const anything =
    c.shownKinds.length > 0 || !!s.sheet || !!rasters?.visible || !!extras?.shown.length || s.hull || s.grid
  const all = (visible: boolean) => {
    if (visible) c.showPoints()
    else {
      c.hideAll()
      rasters?.showOnly([])
      extras?.hideAll()
    }
    setLayersShown(guides, visible)
  }
  return (
    <section
      aria-label="Layers"
      className="flex min-h-0 flex-1 flex-col bg-background text-xs"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        if ((event.target as HTMLElement).closest('input, select, textarea')) return
        onClose()
      }}
    >
      <header className="flex min-h-10 shrink-0 items-center gap-1.5 border-b py-1 pl-3 pr-1">
        <Layers3 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <h2 className="mr-auto font-semibold">Layers</h2>
        <LayersHideAllButton
          shown={anything}
          onToggle={all}
          hideTitle="Hide every layer of the scene"
          showTitle="Show the points and the grid"
        />
        {closeButton}
      </header>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-2">
        <RowFocus.Provider value={focus}>
          <LayerListProvider value={[...sheets, ...guides]}>
            <ul>
              <LayerKinds c={c} />
              <FilterRow c={c} onSection={onSection} />
              {extras && supportsExtra(cloud, 'source') && <SourceRow c={c} extras={extras} />}
              {rasters?.supported && <RasterGroup c={c} rasters={rasters} tileActions={tileActions} />}
              <LayerSwitchGroup
                name="Reference sheet"
                title="One flat sheet directly below the scene"
                icon={<FileImage className={iconClass} aria-hidden />}
                layers={sheets}
              />
              {supportsOrthophoto(cloud) && (
                <li className="py-1 pl-7">
                  <TextButton onClick={() => c.setPhotoOpen(true)}>
                    {c.photo ? 'Manage orthophoto…' : 'Open orthophoto…'}
                  </TextButton>
                </li>
              )}
              {extras && (
                <>
                  <BranchRow c={c} extras={extras} />
                  <ScannerRow c={c} extras={extras} />
                  <OcclusionRow c={c} extras={extras} />
                  <BasemapRow c={c} extras={extras} />
                </>
              )}
              <LayerSwitchGroup name="Guides" icon={<Ruler className={iconClass} aria-hidden />} layers={guides} />
            </ul>
          </LayerListProvider>
        </RowFocus.Provider>
      </div>
    </section>
  )
}
