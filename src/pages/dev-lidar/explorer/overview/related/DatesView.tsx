import { useCallback, useContext, useLayoutEffect, useMemo } from 'react'
import type { ComparisonProduct } from '../../viewChoices'
import type { PanelSession } from '../../panelSession'
import { Columns2, Link2, Scan, X } from 'lucide-react'
import { PointScene, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useKeyedState } from '../../../useKeyedState'
import { RAMPS, resolveRamp, type Ramp } from '../../attributes'
import type { Cloud } from '../../cloud'
import { ACTION, ScaleBar, SELECT } from '../../DisplayControls'
import { HOME, num, VIEWS } from '../../viewState'
import { dateGeometry, type HeightBand, type SeriesIndex, type SurveyPoints } from './dateData'
import { dateProducts } from './dateProducts'
import { DateSession, initialProduct, rememberProduct, useDateChoice } from './dateSession'
import { Distribution, interval, SIDES } from './Distribution'
import { TileComparison } from './TileComparison'
import { RasterComparison } from './RasterComparison'
import { VoxelProfiles } from './VoxelProfiles'
import { SurveyHeading } from './SurveyHeading'
import { COLLECTION, LICENSE, SOURCE } from './surveys'

const views = { Orbit: HOME, Top: VIEWS.Top, Front: VIEWS.Front, Side: VIEWS.Right }
const canvasButton = 'size-8 text-slate-100 hover:bg-white/10 hover:text-white touch:size-10'
type Palette = Ramp | 'RGB'
function SurveyPane({
  pair,
  side,
  band,
  camera,
  move,
  scale,
  edl,
}: {
  pair: SurveyPoints
  side: SeriesIndex
  band: HeightBand | null
  camera: SceneCamera
  move: (next: SceneCamera) => void
  scale: ReturnType<typeof resolveRamp> | null
  edl: boolean
}) {
  const { cloud, record, median, p95 } = pair.samples[side]
  const geometry = useMemo(() => dateGeometry(pair, side, band, scale), [pair, side, band, scale])
  const [picked, setPicked] = useKeyedState<number | null>(
    useMemo(() => ({ cloud, band }), [cloud, band]),
    () => null,
  )
  const row = picked === null ? null : (geometry.indices[picked] ?? null)
  const { positions, colors, count, indices } = geometry
  const label = record.stage + ' · ' + record.date
  return (
    <section aria-label={label} className="flex min-h-0 min-w-0 flex-col bg-[#0b1821] text-white">
      <div className="shrink-0 space-y-1 bg-[#102534] px-3 py-2 text-xs sm:px-4">
        <SurveyHeading record={record} side={side} />
        <div className="flex flex-wrap gap-x-3 text-[11px] tabular-nums text-slate-300">
          <span>
            {num(cloud.ids.length)} of {num(cloud.sourceCount)} returns (
            {num((100 * cloud.ids.length) / cloud.sourceCount, 3)}%)
          </span>
          <span>Median {num(median, 2)} m</span>
          <span title="95th percentile of sampled heights">P95 {num(p95, 2)} m</span>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <PointScene
          positions={positions}
          colors={colors}
          bounds={pair.bounds}
          pointSize={2.2}
          gesturePreview
          eyeDomeLighting={edl}
          background="#0b1821"
          label={label + ' point cloud'}
          camera={camera}
          onCameraChange={move}
          selected={picked}
          onPick={setPicked}
        />
        {count === 0 && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center p-3 text-sm" role="status">
            No sampled returns in this band
          </p>
        )}
        {(band || count > indices.length) && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-[#102534]/90 px-2 py-1 text-xs tabular-nums">
            {num(indices.length)} {count > indices.length ? 'of ' + num(count) + ' drawn' : 'returns'}
            {band ? ' · ' + interval(band) : ''}
          </div>
        )}
        {row !== null && (
          <div
            role="status"
            className="absolute inset-x-2 bottom-2 flex w-fit max-w-[calc(100%-1rem)] items-center gap-2 rounded-md bg-[#102534]/95 pl-3 text-xs tabular-nums text-white ring-1 ring-white/20 sm:bottom-4 sm:left-4"
          >
            Return {num(cloud.ids[row])} · {num(cloud.positions[3 * row + 2], 3)} m
            <Button
              size="icon"
              variant="ghost"
              aria-label={'Clear ' + record.stage + ' pick'}
              className={canvasButton}
              onClick={() => setPicked(null)}
            >
              <X />
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}

function Unavailable({ reason }: { reason: string }) {
  return (
    <div role="status" className="m-auto max-w-md space-y-3 p-6 text-sm">
      <p>{reason}</p>
      <a href={COLLECTION} target="_blank" rel="noreferrer" className="underline">
        View the two Revelstoke survey records
      </a>
    </div>
  )
}

function Comparison({
  products,
  initial,
  request,
}: {
  products: ReturnType<typeof dateProducts>
  initial: ComparisonProduct
  request: number
}) {
  // A Finder request can repeat the previous entry after a manual tab change.
  // Reset only the tab, retaining the paired survey data and camera controls.
  const session = useContext(DateSession)
  const key = useMemo(() => ({ products, initial, request, session }), [products, initial, request, session])
  const [product, chooseProduct] = useKeyedState<ComparisonProduct>(key, () =>
    initialProduct(session, initial, request),
  )
  const { pair, tiles: grids } = products
  const rasters = product === 'rasters' ? products.rasters?.() : null
  const profiles = product === 'profiles' ? products.profiles?.() : null
  const tiles = product === 'tiles' && grids.value
  const pixels = rasters?.value?.layers.length ? rasters.value.layers : null
  const profile = profiles?.value
  const selected = profile ? 'profiles' : pixels ? 'rasters' : tiles ? 'tiles' : 'surveys'
  useLayoutEffect(() => rememberProduct(session, selected, initial, request), [session, selected, initial, request])
  const available = grids.value || products.rasters || products.profiles
  const points = selected === 'surveys' ? products.points() : null
  const scenes = points?.value?.data
  const heading = (
    <>
      <h2
        className={
          available
            ? 'sr-only xl:not-sr-only xl:flex xl:items-center xl:gap-2 xl:text-sm xl:font-semibold'
            : 'flex items-center gap-2 text-sm font-semibold'
        }
      >
        <Columns2 className="size-4 text-teal-700 dark:text-teal-300" aria-hidden />
        Revelstoke Community Forest
      </h2>
      {available && (
        <SegmentedControl
          label="Survey comparison product"
          size="sm"
          fullWidth={false}
          className="max-w-full max-[400px]:[&_button]:px-1 max-[400px]:[&_button]:text-[11px]"
          options={[
            { value: 'surveys', label: 'Surveys' },
            ...(grids.value ? [{ value: 'tiles' as const, label: 'Tile metrics' }] : []),
            ...(products.rasters ? [{ value: 'rasters' as const, label: 'Raster grids' }] : []),
            ...(products.profiles ? [{ value: 'profiles' as const, label: 'Voxel profiles' }] : []),
          ]}
          value={selected}
          onChange={chooseProduct}
        />
      )}
    </>
  )
  const [camera, setCamera] = useDateChoice('camera', HOME)
  const [wantedPalette, setPalette] = useDateChoice('palette', 'Forest')
  const palette = wantedPalette === 'RGB' && !scenes?.rgb ? 'Forest' : wantedPalette
  const [edl, setEdl] = useDateChoice('edl', false)
  const [step, setStep] = useDateChoice('step', 2)
  const [active, choose] = useDateChoice('band', null)
  const changeStep = useCallback(
    (width: 1 | 2 | 5) => {
      setStep(width)
      choose(null)
    },
    [choose, setStep],
  )
  const histogram = points?.value?.bands[step]()
  const scale = useMemo(
    () => (!scenes || palette === 'RGB' ? null : resolveRamp(scenes.domain, palette)),
    [palette, scenes],
  )
  const bands = histogram?.value
  const band = active === null ? null : (bands?.[active] ?? null)
  const view = Object.entries(views).find(
    ([, v]) => v.azimuth === camera.azimuth && v.elevation === camera.elevation,
  )?.[0]
  return (
    <section
      aria-label="Revelstoke survey comparison"
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background text-foreground accent-teal-600"
    >
      {profile ? (
        <VoxelProfiles pair={pair} data={profile}>
          {heading}
        </VoxelProfiles>
      ) : pixels ? (
        <RasterComparison pair={pair} layers={pixels}>
          {heading}
        </RasterComparison>
      ) : tiles ? (
        <TileComparison data={tiles} pair={pair}>
          {heading}
        </TileComparison>
      ) : !scenes || !bands ? (
        <>
          <header className="border-b px-3 py-2">{heading}</header>
          <Unavailable reason={points?.error ?? histogram?.error ?? 'The point samples are unavailable.'} />
        </>
      ) : (
        <>
          <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2 text-xs sm:px-4">
            {heading}
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Link2 aria-hidden className="size-3.5" />
              Linked cameras
            </span>
            <div className="flex flex-wrap items-center gap-1.5 md:ml-auto">
              <StyledSelect
                aria-label="Shared point colours"
                value={palette}
                className={SELECT + ' max-w-[150px] touch:min-h-10'}
                onChange={(e) => setPalette(e.target.value as Palette)}
              >
                <optgroup label="Height above ground">
                  {Object.keys(RAMPS).map((r) => (
                    <option key={r} value={r}>
                      Height · {r}
                    </option>
                  ))}
                </optgroup>
                {scenes.rgb && <option value="RGB">True colour (RGB)</option>}
              </StyledSelect>
              <StyledSelect
                aria-label="Linked camera orientation"
                value={view ?? 'custom'}
                className={SELECT + ' touch:min-h-10'}
                onChange={(e) => setCamera(views[e.target.value as keyof typeof views])}
              >
                {!view && (
                  <option value="custom" disabled>
                    Custom
                  </option>
                )}
                {Object.keys(views).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </StyledSelect>
              <Button
                variant={edl ? 'secondary' : 'outline'}
                aria-label="Eye-dome lighting"
                title="Eye-dome lighting"
                aria-pressed={edl}
                size="field"
                touchSize="default"
                className={ACTION}
                onClick={() => setEdl(!edl)}
              >
                EDL
              </Button>
              <Button
                size="icon-field"
                variant="ghost"
                touchSize="default"
                title="Fit both views"
                aria-label="Fit both views"
                onClick={() => setCamera(HOME)}
              >
                <Scan />
              </Button>
            </div>
          </header>
          <div className="grid min-h-[470px] min-w-0 flex-1 grid-rows-2 gap-px bg-slate-600 md:min-h-[275px] md:grid-cols-2 md:grid-rows-1">
            {SIDES.map((side) => (
              <SurveyPane
                key={side}
                pair={scenes}
                side={side}
                camera={camera}
                move={setCamera}
                scale={scale}
                band={band}
                edl={edl}
              />
            ))}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-[#102534] px-3 py-2 text-xs text-slate-200 sm:px-4">
            {scale ? (
              <div className="flex flex-1 items-center gap-3">
                <span className="whitespace-nowrap">Height (m)</span>
                <div className="max-w-56 flex-1">
                  <ScaleBar domain={scenes.domain} gradient={scale.gradient} format={(n) => num(n, 2)} />
                </div>
              </div>
            ) : (
              <span>RGB from each survey</span>
            )}
            <span className="hidden text-[11px] md:block">
              Drag to orbit · Shift + drag to pan · Scroll to zoom · Pick a return to inspect its height
            </span>
          </div>
          <Distribution step={step} bands={bands} active={active} choose={choose} setStep={changeStep} />
        </>
      )}
      <footer className="shrink-0 space-y-1 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground sm:px-5">
        {selected !== product && <p role="status">The requested comparison is unavailable for these surveys.</p>}
        {grids.error && <p role="status">Tile comparison unavailable. {grids.error}</p>}
        {rasters?.value?.warning && <p role="status">{rasters.value.warning}</p>}
        {rasters?.error && <p role="status">Raster comparison unavailable. {rasters.error}</p>}
        {profiles?.error && <p role="status">Voxel comparison unavailable. {profiles.error}</p>}
        {scenes && (
          <p>
            The previews sample different fractions of each flight. Sampling and occlusion affect the height
            distributions, which include negative heights. Raw intensity ranges differ and are excluded. Alignment is
            unverified. These samples cannot establish changes to individual trees or the effect of thinning.
          </p>
        )}
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span>GPS dates in UTC. DataCite lists 8 May 2025 for the second flight.</span>
          <span>NAD83 / UTM 11N · EPSG:26911</span>
          <a className="underline" href={COLLECTION} target="_blank" rel="noreferrer">
            Collection 210
          </a>
          <a className="underline" href={SOURCE} target="_blank" rel="noreferrer">
            Liam Irwin · Zenodo
          </a>
          <a className="underline" href={LICENSE} target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
        </div>
      </footer>
    </section>
  )
}

export function DatesView({
  cloud,
  other,
  initial = 'surveys',
  request = 0,
  session,
}: {
  cloud: Cloud
  other: Cloud
  initial?: ComparisonProduct
  request?: number
  session?: PanelSession
}) {
  const result = useMemo(() => {
    try {
      return dateProducts(cloud, other)
    } catch (error) {
      return error instanceof Error ? error.message : 'These two surveys cannot be compared.'
    }
  }, [cloud, other])
  if (typeof result === 'string') return <Unavailable reason={result} />
  return (
    <DateSession.Provider value={session}>
      <Comparison products={result} initial={initial} request={request} />
    </DateSession.Provider>
  )
}
