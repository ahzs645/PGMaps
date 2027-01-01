import { useMemo, useState } from 'react'
import { ArrowUpRight, LoaderCircle, RotateCcw } from 'lucide-react'
import { PointScene, type PointSceneProps, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { channelFor, pointColors, resolveRamp } from '../attributes'
import { NAZKO, type Cloud } from '../cloud'
import { ACTION, ScaleBar, SELECT } from '../DisplayControls'
import { isRevelstoke } from '../overview/related/surveys'
import { dimmedColors, instanceScores, LOW_SCORE } from '../sceneData'
import type { LocalSurvey } from '../surveyFile'
import { PLOTS, usePlot } from '../usePlot'
import { HOME, num } from '../viewState'
import type { CatalogPlot } from './catalogData'

interface Props {
  plot: CatalogPlot
  cloud: Cloud
  survey?: LocalSurvey
  onClose: () => void
  onOpen: () => void
}

const limit = 40000

/** Keep the same measured rows for every colour mode, camera and pick. */
function sample(cloud: Cloud) {
  const n = cloud.ids.length
  if (!n || cloud.positions.length !== 3 * n) return null
  const count = Math.min(n, limit)
  const rows = new Uint32Array(count)
  const positions = new Float32Array(3 * count)
  const bounds: PointSceneProps['bounds'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  const height = resolveRamp(cloud.heightRange, 'Forest')
  const colors = new Uint8Array(positions.length)
  for (let i = 0; i < count; i++) {
    const row = Math.floor(((i + 0.5) * n) / count)
    rows[i] = row
    for (let k = 0; k < 3; k++) {
      const v = cloud.positions[3 * row + k]
      if (!Number.isFinite(v)) return null
      positions[3 * i + k] = v
      bounds[k] = Math.min(bounds[k], v)
      bounds[k + 3] = Math.max(bounds[k + 3], v)
    }
    height.writeRgb(colors, 3 * i, positions[3 * i + 2])
  }
  const models = cloud.models.filter((m) => m.instance.length === n && rows.some((row) => m.instance[row] >= 0))
  return { rows, positions, bounds, models, colors, height }
}

function Unavailable() {
  return (
    <p role="alert" className="p-4 text-sm">
      This plot has no point preview available.
    </p>
  )
}

function PreviewScene({ cloud }: { cloud: Cloud }) {
  const points = useMemo(() => sample(cloud), [cloud])
  const [camera, move] = useState<SceneCamera>(HOME)
  const [mode, setMode] = useState<'height' | 'instance'>('height')
  const [modelId, setModel] = useState('')
  const [edl, setEdl] = useState(false)
  const [picked, pick] = useState<number | null>(null)
  const model = mode === 'instance' ? (points?.models.find((m) => m.id === modelId) ?? points?.models[0]) : undefined
  const trees = useMemo(() => {
    if (!model || !points) return null
    // Use the same palette assignment as Points. Spatial category slots are computed over the whole plot.
    const channel = channelFor(cloud, model, 'instance')
    const rgb = pointColors(cloud, channel, 'Forest', false, channel.domain)
    const scores = instanceScores(cloud, 'points', model.id, 'instance')
    const colors = scores ? dimmedColors(rgb, scores) : rgb
    const sampled = new Uint8Array(points.positions.length)
    for (let i = 0; i < points.rows.length; i++) {
      const offset = 3 * points.rows[i]
      for (let k = 0; k < 3; k++) sampled[3 * i + k] = colors[offset + k]
    }
    return { colors: sampled, dimmed: !!scores }
  }, [cloud, model, points])
  if (!points) return <Unavailable />
  const row = picked === null ? null : points.rows[picked]
  const tree = model && row !== null ? model.instance[row] : null
  const count = num(points.rows.length) + ' of ' + num(cloud.ids.length) + ' loaded returns'
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label="Preview colour"
          size="sm"
          fullWidth={false}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'height', label: 'Height' },
            {
              value: 'instance',
              label: 'Trees',
              disabled: !points.models.length,
              title: points.models.length ? 'Colour by tree ID' : 'No assigned trees in this sample',
            },
          ]}
        />
        <div className="flex items-center gap-1">
          <Button
            size="field"
            variant={edl ? 'secondary' : 'outline'}
            touchSize="default"
            className={ACTION}
            aria-pressed={edl}
            aria-label="Eye-dome lighting"
            title="Eye-dome lighting"
            onClick={() => setEdl(!edl)}
          >
            EDL
          </Button>
          <Button
            size="icon-field"
            variant="outline"
            touchSize="default"
            aria-label="Reset preview camera"
            title="Reset preview camera"
            onClick={() => move(HOME)}
          >
            <RotateCcw />
          </Button>
        </div>
      </div>
      <div className="relative h-[clamp(12rem,45dvh,26rem)] overflow-hidden rounded-lg bg-[#02090e] text-white">
        <PointScene
          label={cloud.label + (model ? ' by ' + model.label + ' tree ID' : ' by height above ground')}
          camera={camera}
          onCameraChange={move}
          bounds={points.bounds}
          positions={points.positions}
          colors={trees?.colors ?? points.colors}
          fieldOfView={60}
          backgroundTop="#24596a"
          background="#02090e"
          requireZoomModifier
          gesturePreview
          eyeDomeLighting={edl}
          selected={picked}
          onPick={pick}
        />
        {row !== null && (
          <p
            role="status"
            className="pointer-events-none absolute inset-x-2 bottom-2 w-fit max-w-[calc(100%-1rem)] rounded-md bg-[#0b1821]/90 px-2 py-1.5 text-xs tabular-nums"
          >
            Return {num(cloud.ids[row])} · {num(cloud.positions[3 * row + 2], 2)} m
            {tree !== null && (tree < 0 ? ' · Unassigned' : ' · Tree ID ' + tree)}
          </p>
        )}
      </div>
      {model ? (
        <div className="flex flex-wrap items-center gap-2">
          <StyledSelect
            aria-label="Preview tree model"
            className={SELECT + ' w-auto max-w-full touch:min-h-10'}
            value={model.id}
            onChange={(e) => setModel(e.target.value)}
          >
            {points.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </StyledSelect>
          <p className="min-w-36 flex-1 text-muted-foreground">
            Colours repeat. Grey marks unassigned returns.{trees?.dimmed && <> Dark grey marks scores ≤ {LOW_SCORE}.</>}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-2">
          <span>Height above ground</span>
          <div className="min-w-32 flex-1">
            <ScaleBar domain={cloud.heightRange} gradient={points.height.gradient} format={(n) => num(n, 2) + ' m'} />
          </div>
        </div>
      )}
      <p className="text-muted-foreground tabular-nums">
        {count} shown{cloud.sourceCount > cloud.ids.length && ' · ' + num(cloud.sourceCount) + ' source returns'}.
      </p>
    </>
  )
}

function RequestedPlot({ plot, survey }: Pick<Props, 'plot' | 'survey'>) {
  const { cloud, error, retry } = usePlot(plot.id, survey)
  if (error)
    return (
      <div role="alert" className="space-y-3 p-4">
        <p>Could not load the point preview for {plot.label}.</p>
        <Button size="sm" variant="outline" onClick={retry}>
          Retry preview
        </Button>
      </div>
    )
  if (!cloud)
    return (
      <p role="status" className="flex items-center gap-2 p-4">
        <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
        Loading plot preview…
      </p>
    )
  return cloud.id === plot.id ? <PreviewScene cloud={cloud} /> : <Unavailable />
}

/** Mounted only by the explicit Preview 3D action. The catalogue itself stays static. */
export function PlotPreview3D({ plot, cloud, survey, onClose, onOpen }: Props) {
  const current = plot.id === cloud.id && !cloud.local && !cloud.detailTile
  const available =
    plot.id === NAZKO ? survey?.overview : isRevelstoke(plot.id) ? survey?.pair?.[plot.id] : PLOTS.includes(plot.id)
  return (
    <PanelDialog
      title="3D preview"
      subtitle={plot.label}
      size="md"
      closeLabel="Close 3D preview"
      onClose={onClose}
      onOpenEffect={() => undefined}
      bodyClassName="space-y-3 text-xs workspace-sm:p-4"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-36 flex-1 text-[11px] leading-relaxed text-muted-foreground">
            Drag to orbit. Pick a return to inspect it. Use Ctrl or ⌘ + scroll, pinch or +/− to zoom.
          </p>
          <Button
            size="field"
            touchSize="default"
            className={ACTION + ' bg-teal-700 text-white hover:bg-teal-800'}
            onClick={onOpen}
          >
            Open Points <ArrowUpRight />
          </Button>
        </div>
      }
    >
      <ErrorBoundary key={plot.id} fallback={<Unavailable />}>
        {current ? (
          <PreviewScene cloud={cloud} />
        ) : available ? (
          <RequestedPlot plot={plot} survey={survey} />
        ) : (
          <Unavailable />
        )}
      </ErrorBoundary>
    </PanelDialog>
  )
}
