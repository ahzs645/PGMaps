import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowUpRight, Link2, Pause, Rotate3D, RotateCcw, X } from 'lucide-react'
import { PointScene, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StepMarker } from '@/components/ui/step-section'
import { TabBar } from '@/components/ui/tab-bar'
import { ACTION, ScaleBar, SELECT } from '../DisplayControls'
import { NAZKO, type Cloud, type Segmentation } from '../cloud'
import { isRevelstoke, LICENSE, REVELSTOKE, SOURCE, type SurveyId } from '../overview/related/surveys'
import { HOME, num, VIEWS } from '../viewState'
import {
  boundsFor,
  compare,
  groupSize,
  highlightGroup,
  methodLayers,
  plotFrame,
  stepsFor,
  type Destination,
  type GridMode,
  type Layer,
  type SegmentMode,
  type Step,
} from './comparison'

interface MethodsProps {
  cloud: Cloud
  /** Point and section links can carry a zero-based source row in this same Cloud. */
  onOpen: (name: Destination, row?: number) => void
}

const destinations: Record<Destination, string> = {
  points: 'Inspect points',
  section: 'Cut a section',
  rasters: 'Compare rasters',
  voxels: 'Explore voxels',
  surface: 'Explore surface',
  tiles: 'Compare tiles',
}

function Legend({ layer, row }: { layer: Layer; row: number | null }) {
  const selectedId = row === null ? undefined : layer.categoryIds?.[row]
  return (
    <div className="flex min-h-11 items-center justify-center border-t border-white/10 bg-[#0e202e] px-3 py-1 text-[11px] text-slate-200">
      {layer.gradient && layer.domain ? (
        <div className="w-full max-w-80">
          <ScaleBar
            gradient={layer.gradient}
            domain={layer.domain}
            format={(v) => num(v, 3) + (layer.unit ? ' ' + layer.unit : '')}
          />
        </div>
      ) : layer.categories ? (
        <div
          role="group"
          aria-label={layer.title + ' legend'}
          className="flex flex-wrap justify-center gap-x-1.5 gap-y-0.5"
        >
          {layer.categories.map((item) => {
            const selected = item.id === selectedId
            return (
              <span
                key={item.id}
                aria-current={selected || undefined}
                className={
                  'inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1 ' +
                  (selected ? 'bg-white font-semibold text-slate-950 underline underline-offset-2' : '')
                }
              >
                <span
                  className="size-2.5 shrink-0 rounded-full ring-1 ring-slate-950"
                  style={{ background: item.color }}
                />
                {item.name}
              </span>
            )
          })}
        </div>
      ) : (
        layer.note
      )}
    </div>
  )
}

function ModelChoice({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Segmentation[]
  value: Segmentation
  onChange: (id: string) => void
}) {
  return (
    <StyledSelect
      className={SELECT + ' max-w-full font-medium'}
      aria-label={label}
      value={value.id}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((m) => (
        <option key={m.id} value={m.id}>
          {m.label}
        </option>
      ))}
    </StyledSelect>
  )
}

function Credit({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      {children}
    </a>
  )
}

function RevelstokeSource({ id }: { id: SurveyId }) {
  const record = REVELSTOKE[id]
  const docs = 'https://3dtrees.earth/docs/methods/workflows/default/11#stage-'
  return (
    <div className="space-y-1">
      <p>
        <Credit url={SOURCE}>Liam Irwin · Revelstoke Community Forest</Credit> ·{' '}
        <Credit url={LICENSE}>CC BY 4.0</Credit> · <Credit url={record.url}>3Dtrees {id}</Credit>. PGMaps displays the
        coarsest point level from {num(record.count)} returns. XY uses NAD83 / UTM zone 11N in metres. The publisher
        supplied ground-normalized heights.
      </p>
      {id === '3793' && (
        <p>
          3Dtrees dates this flight to 10 May 2025 using the point timestamps in UTC.{' '}
          <Credit url="https://api.datacite.org/dois/10.5281/zenodo.16413783">DataCite</Credit> lists 8 May 2025.
        </p>
      )}
      <p>
        3Dtrees lists classes and groups from <Credit url={docs + 'forestmamba'}>ForestMamba</Credit> and{' '}
        <Credit url={docs + 'sat'}>SegmentAnyTree</Credit>. DetailView adds species predictions to{' '}
        <Credit url={docs + 'species_forestmamba'}>ForestMamba groups</Credit> and{' '}
        <Credit url={docs + 'species_sat'}>SegmentAnyTree groups</Credit>. These method credits come from workflow 11 in
        the pre-thinning viewer. The records do not confirm the run versions.
      </p>
      <p>
        Both scenes show one flight. IDs cannot track trees across dates. Sampling and canopy cover affect visibility.
        Alignment between flights remains unverified, so differences in counts alone cannot establish tree loss.
      </p>
    </div>
  )
}

function Source({ cloud }: { cloud: Cloud }) {
  const record = isRevelstoke(cloud.id) ? REVELSTOKE[cloud.id] : undefined
  return (
    <details className="max-w-4xl text-[11px] leading-relaxed text-muted-foreground">
      <summary className="cursor-pointer py-1 font-medium text-teal-800 dark:text-teal-300">
        Source and limits · {cloud.label} {record && '· ' + record.date} · {num(cloud.ids.length)}{' '}
        {record || cloud.id === NAZKO ? 'sampled returns' : 'returns'}
      </summary>
      {record ? (
        <RevelstokeSource id={record.id} />
      ) : cloud.id === NAZKO ? (
        <p>
          <Credit url="https://doi.org/10.5281/zenodo.16413742">Liam A.K. Irwin, Nazko forest, 5 October 2024</Credit>
          {' · '}
          <Credit url={LICENSE}>CC BY 4.0</Credit>. This preview uses{' '}
          {cloud.detailTile ? 'four point levels in tile ' + cloud.detailTile : 'the two coarsest point levels'} from
          the {num(cloud.sourceCount)} returns in 3Dtrees dataset 3794. Sampling favours spatial coverage and changes
          point density. XY uses BC Albers in metres.
        </p>
      ) : (
        <>
          <p>
            BC 093G086 inventory · {cloud.size} × {cloud.size} m core. Source elevations use CGVD2013. Local coordinates
            use NAD83(CSRS) UTM zone 10N in metres. Conclusions apply to this core.
          </p>
          <p className="break-all">Source SHA-256 · {cloud.source}</p>
        </>
      )}
      <p>
        These scenes use all loaded returns before any explorer filters. Model predictions come from saved outputs.
        {!record && ' Their versions are unavailable in the point records.'}
      </p>
    </details>
  )
}

function MethodComparison({ cloud, onOpen }: MethodsProps) {
  const prefix = useId()
  const [step, setStep] = useState<Step>('height')
  const [segmentMode, setSegmentMode] = useState<SegmentMode>('segments')
  const [modelIds, setModelIds] = useState<string[]>([])
  const [speciesId, setSpeciesId] = useState('')
  const [mode, setMode] = useState<GridMode>('surface')
  const [row, setRow] = useState<number | null>(null)
  const [focusGroups, setFocusGroups] = useState(true)
  const [camera, setCamera] = useState<SceneCamera>(HOME)
  const [rotate, setRotate] = useState(false)
  const reducedMotion = useReducedMotion()
  const steps = stepsFor(cloud)
  const record = isRevelstoke(cloud.id) ? REVELSTOKE[cloud.id] : undefined
  const species = cloud.models.filter((m) => m.species && m.probability)
  const score = useMemo(() => cloud.models.find((m) => m.score?.some(Number.isFinite)), [cloud.models])
  const comparison = step === 'segments' && score ? segmentMode : step
  // A model can supply groups without classes. Keep a chosen side whenever that output exists.
  const options = step === 'classes' ? cloud.models.filter((m) => m.semantic) : cloud.models
  const selected = modelIds.map((id) => options.find((m) => m.id === id))
  const first =
    step === 'species'
      ? (species.find((m) => m.id === speciesId) ?? species[0])
      : comparison === 'score' && score
        ? score
        : (selected[0] ?? options.find((m) => m !== selected[1])!)
  const second = selected[1] ?? options.find((m) => m !== first)!
  const sharedLayers = useMemo(() => methodLayers(cloud), [cloud])
  const pair = useMemo(
    () => compare(cloud, comparison, first, second, mode, sharedLayers),
    [cloud, comparison, first, second, mode, sharedLayers],
  )
  const frame = useMemo(() => plotFrame(cloud), [cloud])
  const bounds = useMemo(() => boundsFor(frame, pair), [frame, pair])
  const overlap = useMemo(
    () => (comparison === 'segments' && row !== null ? groupSize(first, second, row) : null),
    [first, second, row, comparison],
  )
  const grouped = overlap && (overlap.left > 0 || overlap.right > 0)
  const layers = useMemo(
    () =>
      grouped && row !== null && focusGroups
        ? [highlightGroup(pair.a, first, row), highlightGroup(pair.b, second, row)]
        : [pair.a, pair.b],
    [grouped, row, focusGroups, pair, first, second],
  )
  const move = (next: SceneCamera) => {
    setRotate(false)
    setCamera(next)
  }
  const select = (i: number | null) => {
    setRotate(false)
    setRow(i)
  }
  const inspectPeak = () => {
    let peak = 0
    for (let i = 1; i < cloud.ids.length; i++) if (cloud.positions[i * 3 + 2] > cloud.positions[peak * 3 + 2]) peak = i
    select(peak)
  }
  const changeModel = (index: number, id: string) => {
    const ids = [first.id, second.id]
    // Swapping sides keeps the two model comparisons distinct.
    if (ids[1 - index] === id) ids.reverse()
    else ids[index] = id
    setModelIds(ids)
  }

  useEffect(() => {
    if (!rotate || reducedMotion) return
    let frame = 0,
      previous = performance.now()
    const tick = (now: number) => {
      const elapsed = now - previous
      if (elapsed >= 1000 / 24) {
        previous = now
        setCamera((old) => ({ ...old, azimuth: (old.azimuth + Math.min(elapsed, 100) * 0.014) % 360 }))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [rotate, reducedMotion])

  return (
    <section
      aria-label="Processing methods"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-b px-2">
        <TabBar<Step>
          idPrefix={prefix}
          value={step}
          label="Processing step"
          variant="underline"
          className="w-full gap-0 border-none max-sm:[&_button]:flex-1 max-sm:[&_button]:justify-center max-sm:[&_button]:px-1.5 max-[380px]:[&_button]:text-[11px] md:w-auto"
          activeClassName="border-teal-600 text-teal-800 dark:text-teal-300"
          options={steps.map((item, i) => ({
            ...item,
            marker: (
              <StepMarker
                step={i + 1}
                status={step === item.value ? 'current' : 'todo'}
                className={
                  'hidden size-5 text-[11px] sm:flex ' +
                  (step === item.value ? 'border-teal-700 bg-teal-700 text-white' : '')
                }
              />
            ),
          }))}
          onChange={setStep}
        />
        <div className="flex items-center gap-0.5 py-1 text-[11px] max-md:w-full">
          <span className="mr-auto inline-flex items-center gap-1.5 pr-2 text-muted-foreground">
            <Link2 className="size-4 text-teal-700 dark:text-teal-300" /> Linked views
          </span>
          <Button variant="ghost" size="field" touchSize="default" className={ACTION} onClick={() => move(VIEWS.Top)}>
            Top
          </Button>
          <Button variant="ghost" size="field" touchSize="default" className={ACTION} onClick={() => move(VIEWS.Front)}>
            Side
          </Button>
          {!reducedMotion && (
            <Button
              variant={rotate ? 'secondary' : 'ghost'}
              size="field"
              touchSize="default"
              className={ACTION}
              aria-pressed={rotate}
              onClick={() => setRotate(!rotate)}
            >
              {rotate ? <Pause /> : <Rotate3D />} {rotate ? 'Pause' : 'Rotate'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-field"
            title="Reset both cameras"
            aria-label="Reset both cameras"
            onClick={() => move(HOME)}
          >
            <RotateCcw />
          </Button>
        </div>
      </div>
      <div
        role="tabpanel"
        id={prefix + '-panel-' + step}
        aria-labelledby={prefix + '-tab-' + step}
        className="flex min-h-fit flex-1 flex-col"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 md:px-5">
          <h2 className="text-sm font-semibold">{pair.title}</h2>
          {step === 'structure' ? (
            <SegmentedControl<GridMode>
              label="Grid comparison"
              options={[
                { value: 'surface', label: 'Surface' },
                { value: 'voxels', label: 'Voxels' },
              ]}
              value={mode}
              onChange={setMode}
              fullWidth={false}
              size="sm"
            />
          ) : step === 'segments' && score ? (
            <SegmentedControl<SegmentMode>
              label="Segment comparison"
              options={[
                { value: 'segments', label: 'Groups' },
                { value: 'score', label: score.label + ' score' },
              ]}
              value={segmentMode}
              onChange={setSegmentMode}
              fullWidth={false}
              size="sm"
            />
          ) : step === 'species' ? (
            <ModelChoice label="Species model" options={species} value={first} onChange={setSpeciesId} />
          ) : (
            <span className="text-[11px] text-muted-foreground">
              {num(cloud.ids.length)} {record || cloud.id === NAZKO ? 'sampled' : 'core'} returns ·{' '}
              {record ? record.stage + ' · ' + record.date : frame.side + ' × ' + frame.side + ' m'}
            </span>
          )}
        </div>
        {/* Both scenes need equal viewport heights for the linked projection, even when one legend wraps. */}
        <div className="grid min-h-[442px] flex-1 grid-cols-1 grid-rows-[auto_minmax(144px,1fr)_auto_auto_minmax(144px,1fr)_auto] gap-x-px bg-[#2c4351] text-slate-50 sm:min-h-[278px] sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-[auto_minmax(180px,1fr)_auto]">
          {layers.map((layer, index) => (
            <div key={index} className="contents">
              <div className="flex min-h-9 min-w-0 items-center gap-2 bg-[#0b1821] px-3 pt-1 text-xs font-medium">
                <span className="inline-flex size-5 items-center justify-center rounded bg-teal-300/15 text-[11px] font-semibold text-teal-200">
                  {index ? 'B' : 'A'}
                </span>
                {comparison === 'segments' || comparison === 'classes' ? (
                  <ModelChoice
                    label={'Model ' + (index ? 'B' : 'A')}
                    options={options}
                    value={index ? second : first}
                    onChange={(id) => changeModel(index, id)}
                  />
                ) : (
                  layer.title
                )}
                {row !== null && (
                  <span className="ml-auto text-right text-[11px] tabular-nums text-teal-200">{layer.read(row)}</span>
                )}
              </div>
              <div className="relative min-h-0 min-w-0 bg-[#0b1821]">
                <div className="absolute inset-0">
                  <PointScene
                    {...layer.geometry}
                    lines={frame.lines}
                    bounds={bounds[index]}
                    camera={camera}
                    onCameraChange={move}
                    selected={row === null ? null : layer.indexForRow(row)}
                    onPick={(i) => select(i === null ? null : layer.rowForIndex(i))}
                    background="#0b1821"
                    label={(index ? 'B · ' : 'A · ') + layer.title}
                    gesturePreview
                  />
                </div>
              </div>
              <Legend layer={layer} row={row} />
            </div>
          ))}
        </div>
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-3 py-1 text-xs md:px-5">
          {row === null ? (
            <>
              <span className="text-muted-foreground">Drag either view to orbit · Pick a return to compare</span>
              <Button
                variant="outline"
                size="field"
                touchSize="default"
                className={ACTION + ' ml-auto'}
                onClick={inspectPeak}
              >
                Inspect peak
              </Button>
            </>
          ) : (
            <>
              <span role="status" className="font-medium tabular-nums">
                Return #{cloud.ids[row]} · A {pair.a.read(row)} · B {pair.b.read(row)}
              </span>
              {overlap && (
                <span className="text-muted-foreground">
                  {grouped
                    ? 'Group sizes ' +
                      num(overlap.left) +
                      ' and ' +
                      num(overlap.right) +
                      ' · ' +
                      num(overlap.shared) +
                      ' shared returns'
                    : 'Neither model assigned this return to a group'}
                </span>
              )}
              <div className="ml-auto flex items-center gap-2">
                {grouped && (
                  <Button
                    variant="outline"
                    size="field"
                    touchSize="default"
                    className={ACTION}
                    onClick={() => setFocusGroups(!focusGroups)}
                  >
                    {focusGroups ? 'Show all groups' : 'Focus groups'}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="field"
                  touchSize="default"
                  className={ACTION}
                  onClick={() => select(null)}
                >
                  <X /> Clear pick
                </Button>
              </div>
            </>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-5 gap-y-2 px-3 py-3 md:px-5">
          <div className="max-w-4xl flex-[1_1_400px] text-xs leading-relaxed">
            <p>{pair.explanation}</p>
            <Source cloud={cloud} />
          </div>
          <div className="flex flex-wrap gap-2">
            {pair.links.map((name, i) => (
              <Button
                key={name}
                variant={i ? 'outline' : 'default'}
                size="field"
                touchSize="default"
                className={ACTION + (i ? '' : ' bg-teal-700 text-white hover:bg-teal-800')}
                onClick={() => {
                  if (row !== null && (name === 'points' || name === 'section')) onOpen(name, row)
                  else onOpen(name)
                }}
              >
                {destinations[name]} <ArrowUpRight />
              </Button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

export function MethodsView(props: MethodsProps) {
  return <MethodComparison key={props.cloud.id + '-' + (props.cloud.detailTile ?? 'plot')} {...props} />
}
