import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ACTION, Section } from '../DisplayControls'
import { NAZKO, type Cloud } from '../cloud'
import { savePanelSession, type PanelSession } from '../panelSession'
import { num } from '../viewState'
import { ReturnControls, type ReturnStyle } from './OverlayControls'
import { tileProduct } from './overlays'
import { RasterCanvas, type RasterInspection } from './RasterCanvas'
import { LocalImport, SheetControls, SheetRow } from './SheetControls'
import { pointProducts, surveyProducts, terrainProduct, type Frame, type Product } from './products'
import { moveSheet, toSheet, type Sheet, type StackSettings } from './stack'
import { nativeCode, readRasterSettings, restoreLayers, type RasterState } from './rasterSettings'

interface Props {
  cloud: Cloud
  session?: PanelSession
  /** An app-provided, local copy of the optional Nazko terrain product. */
  terrainUrl?: string
}

interface Products {
  products: ReturnType<typeof pointProducts>
  source: ReturnType<typeof surveyProducts>
  ground: Product | null
  warning?: string
}

type LocalRaster = RasterState & Products & RasterInspection & { cloud: Cloud; initial: Sheet[] }

async function readTerrain(url: string, frame: Frame, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw Error('The local Nazko terrain grid is unavailable.')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return terrainProduct(await new Response(stream).json(), frame)
}

function Workbench({
  cloud,
  products,
  source,
  ground,
  warning,
  session,
  saved,
}: Props & Products & { saved?: LocalRaster }) {
  const { frame, dsm, canopies, counts, outside } = products
  const { layers, warning: gridWarning } = source
  const sourceGrid = !!(layers.dtm || layers.dsm || layers.chm)
  const [initial] = useState(() => {
    if (saved) return saved.initial
    const metrics = cloud.tiles?.length && !cloud.detailTile ? [{ ...toSheet(tileProduct(cloud)), visible: false }] : []
    if (sourceGrid) {
      // Prefer the source products and keep the sample-based alternatives available for comparison.
      const primary = [layers.chm ?? canopies[0], layers.dsm ?? dsm, layers.dtm ?? ground]
      const comparison = [layers.dsm && { ...dsm, id: 'height', label: 'Height · maximum' }, layers.chm && canopies[0]]
      return [
        ...primary.flatMap((p) => (p ? [toSheet(p)] : [])),
        ...metrics,
        ...comparison.flatMap((p) => (p ? [{ ...toSheet(p), visible: false }] : [])),
      ]
    }
    const primary = dsm.id === 'height' ? [dsm, canopies[0]] : [canopies[0], dsm, ground]
    return [...primary.flatMap((p) => (p ? [toSheet(p)] : [])), ...metrics]
  })
  const [start] = useState(
    () =>
      saved ??
      restoreLayers(cloud, initial, canopies, readRasterSettings(cloud, session?.initialHash ?? ''), (key, mode) =>
        tileProduct(cloud, key, mode),
      ),
  )
  const [points, setPoints] = useState<ReturnStyle>(start.points)
  const [sheets, setSheets] = useState(start.sheets)
  const multiple = sheets.length > 1
  const [id, setId] = useState(start.active)
  const [settings, setSettings] = useState<StackSettings>(start.settings)
  const remember = (inspection: RasterInspection) => {
    if (!session) return
    const state: LocalRaster = {
      cloud,
      products,
      source,
      ground,
      warning,
      initial,
      sheets,
      active: id,
      settings,
      points,
      ...inspection,
    }
    savePanelSession(session, state, nativeCode(cloud, initial, state))
  }
  const active = sheets.findIndex((s) => s.id === id)
  const sheet = sheets[active]
  const update = (target: string, patch: Partial<Sheet>) =>
    setSheets((previous) => previous.map((row) => (row.id === target ? { ...row, ...patch } : row)))
  const allVisible = sheets.every((s) => s.visible)
  const setVisibility = (target: boolean | string) => {
    if (typeof target === 'string') setId(target)
    if (target !== true && points.visible) setPoints({ ...points, visible: false })
    setSheets((previous) =>
      previous.map((row) => ({ ...row, visible: typeof target === 'boolean' ? target : row.id === target })),
    )
  }
  const configure = (patch: Partial<StackSettings>) => setSettings((current) => ({ ...current, ...patch }))
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
      <aside
        className="order-2 min-w-0 shrink-0 border-r bg-background md:order-1 md:w-[308px] md:overflow-y-auto xl:w-[332px]"
        aria-label="Raster controls"
      >
        <Section
          title={multiple ? 'Layer order' : 'Layer'}
          action={
            multiple && (
              <Button
                size="field"
                touchSize="default"
                className={ACTION}
                variant="outline"
                onClick={() => setVisibility(!allVisible)}
              >
                {allVisible ? 'Hide all' : 'Show all'}
              </Button>
            )
          }
        >
          <ReturnControls cloud={cloud} style={points} update={setPoints} />
          <div className="-mx-2 space-y-1">
            {sheets.map((s, i) => (
              <SheetRow
                key={s.id}
                sheet={s}
                active={s.id === id}
                first={i === 0}
                last={i === sheets.length - 1}
                onSelect={() => setId(s.id)}
                onToggle={() => update(s.id, { visible: !s.visible })}
                onSolo={() => setVisibility(s.id)}
                onMove={(step) => setSheets((previous) => moveSheet(previous, i, step))}
              />
            ))}
          </div>
          {warning && <InlineAlert tone="warning">{warning}</InlineAlert>}
          {gridWarning && (
            <InlineAlert tone="warning">
              {gridWarning}
              {cloud.id === NAZKO && ground && ' A separate terrain file supplied the DTM.'}
            </InlineAlert>
          )}
          <p className="text-[11px] leading-4 text-muted-foreground">
            {sourceGrid
              ? '3Dtrees grids and sampled layers use normalized heights. '
              : dsm.id === 'height'
                ? 'The survey uses normalized heights. No terrain grid is attached. '
                : 'Each sheet has its own vertical reference. '}
            {settings.mode === 'relief'
              ? 'Relief starts at each layer’s minimum. Light from the northwest shades the colours.'
              : 'Flat sheets show the original colour scales.'}{' '}
            {multiple && 'Vertical gaps separate the layers for display.'}
          </p>
          {multiple && (
            <NumericRangeField
              label="Layer spacing"
              min={1}
              max={frame.width}
              value={settings.gap}
              unit="m"
              onChange={(gap) => configure({ gap })}
              disabled={sheets.filter((s) => s.visible).length + Number(points.visible) < 2}
            />
          )}
          {settings.mode === 'relief' && (
            <NumericRangeField
              label="Relief scale"
              min={0.25}
              max={5}
              step={0.25}
              value={settings.gain}
              display={num(settings.gain, 2) + '×'}
              onChange={(gain) => configure({ gain })}
            />
          )}
          <ToggleRow
            label="Mark NoData in grey"
            tone="teal"
            active={settings.markMissing}
            onClick={() => configure({ markMissing: !settings.markMissing })}
          />
        </Section>
        <SheetControls
          key={id}
          sheet={sheet}
          frame={frame}
          cloud={cloud}
          canopies={canopies}
          onChange={(patch) => update(id, patch)}
          onRemove={() => {
            const keep = sheets.filter((s) => s.id !== id)
            setSheets(keep)
            setId((keep.find((s) => s.visible) ?? keep[0]).id)
          }}
        />
        <LocalImport
          frame={frame}
          retained={!!session}
          total={sheets.length}
          onAdd={(local) => {
            setSheets((previous) => [local, ...previous])
            setId(local.id)
          }}
        />
        <section className="space-y-1 p-4 text-[11px] leading-relaxed text-muted-foreground">
          <h3 className="text-xs font-medium text-foreground">
            {frame.crs} · {sourceGrid ? 'Native grids' : '1 m cells'}
          </h3>
          <p>
            Plot frame starts at {num(frame.west)} E, {num(frame.north)} N in the northwest. Exports use each grid’s
            cell centres.
          </p>
          {sourceGrid && (
            <p>
              The source rasters come from 3Dtrees. The height maximum and canopy proxy use the display sample. Each
              pick compares the cells containing the same position across all layers.
              {cloud.id === NAZKO &&
                (layers.dsm || layers.chm) &&
                ' The half-metre grids start 0.5 m east of the plot frame.'}
            </p>
          )}
          <p>
            {num(cloud.ids.length - outside)} returns on this grid.{' '}
            {outside > 0 && num(outside) + ' outside the grid. '}
            {cloud.id === NAZKO && !sourceGrid
              ? 'The surface and canopy use a display sample. The terrain uses the full source grid when available.'
              : sourceGrid || dsm.id === 'height'
                ? 'The grid covers the display frame. Sampled maxima can miss higher returns. Empty cells remain unmeasured.'
                : 'The analysis uses the original core returns. Missing cells remain empty.'}
          </p>
        </section>
      </aside>
      <RasterCanvas
        frame={frame}
        initial={saved ?? { camera: start.camera, centre: null, point: null }}
        remember={remember}
        sheets={sheets}
        active={active}
        settings={settings}
        cloud={cloud}
        points={points}
        counts={counts}
        setMode={(mode) => configure({ mode })}
        select={setId}
      />
    </div>
  )
}

function RasterPlot({ cloud, terrainUrl, session }: Props) {
  const [saved] = useState(() => {
    const previous = session?.local as LocalRaster | undefined
    return previous?.cloud === cloud ? previous : undefined
  })
  const products = useMemo(() => saved?.products ?? pointProducts(cloud), [cloud, saved])
  const source = useMemo(
    () => saved?.source ?? surveyProducts(cloud.rasters, cloud.id, products.frame),
    [cloud, products.frame, saved],
  )
  const [terrain, setTerrain] = useState<{ layer: Product | null; warning?: string } | null>(null)
  const local = !saved && cloud.id === NAZKO && !source.layers.dtm ? terrainUrl : undefined
  useEffect(() => {
    if (!local) return
    const request = new AbortController()
    readTerrain(local, products.frame, request.signal)
      .then((layer) => {
        if (!request.signal.aborted) setTerrain({ layer })
      })
      .catch(() => {
        if (!request.signal.aborted)
          setTerrain({
            layer: null,
            warning: 'The local DTM could not be read or aligned. Sampled layers remain available.',
          })
      })
    return () => request.abort()
  }, [local, products.frame])
  if (local && !terrain)
    return (
      <div className="m-auto">
        <InlineAlert loading>Reading the terrain grid…</InlineAlert>
      </div>
    )
  return (
    <Workbench
      cloud={cloud}
      session={session}
      saved={saved}
      products={products}
      source={source}
      ground={saved?.ground ?? terrain?.layer ?? products.dtm}
      warning={
        saved
          ? saved.warning
          : (terrain?.warning ??
            (cloud.id === NAZKO && !local && !cloud.rasters?.dtm ? 'This build contains no Nazko DTM.' : undefined))
      }
    />
  )
}

export function RasterView(props: Props) {
  if (!props.cloud.ids.length) return <InlineAlert>Load point returns to inspect raster cells.</InlineAlert>
  if (props.cloud.local || props.cloud.id === 'local')
    return <InlineAlert>Open Surface to grid this local point cloud.</InlineAlert>
  return <RasterPlot key={props.cloud.id + (props.terrainUrl ?? '')} {...props} />
}
