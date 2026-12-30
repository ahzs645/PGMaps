import { useMemo, useState, type ReactNode } from 'react'
import type { Pixels } from '@/lib/photoMatching/skylineFit'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import type { PairResidualRow } from '@/lib/photoMatching/pairResiduals'
import { PairMarks } from '@/components/photo-matching/PointPairs'
import { CompareModes, CompareSettings, type SharedCompareMode } from '@/components/photo-matching/CompareControls'
import { usePhotoComparison } from '@/components/photo-matching/PhotoComparison'
import { PhotoLayersButton, photoLayerItem } from '@/components/photo-matching/PhotoLayers'
import { Picture } from './Picture'
import { PhotoStage } from '@/components/photo-matching/PhotoStage'
import type { CameraAngles, PhotoScene } from '@/components/photo-matching/photoScene'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { LayerList } from '@/components/ui/layer-list'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import { sameCamera } from './camera'
import type { TerrainResponse } from './terrain'

const layers = [
  {
    id: 'ridge',
    label: 'Terrain skyline',
    color: '#68ffdc',
    source: 'Highest terrain in the current view, sampled from USGS 3DEP.',
  },
  {
    id: 'line',
    label: 'Frame skyline',
    color: '#ffcb39',
    source: 'Possible sky edge read from the frame during the heading search.',
  },
] as const
const initial = { ridge: true, line: true, points: true }
const pairColor = '#ff83d2'
type Trace = Array<{ x: number; y: number } | null>

function Outline({ trace, color }: { trace: Trace; color: string }) {
  const path = useMemo(() => {
    return trace
      .map((p, i) => {
        if (!p) return ''
        const command = !trace[i - 1] ? 'M' : 'L'
        return command + p.x.toFixed(1) + ' ' + p.y.toFixed(1)
      })
      .join(' ')
  }, [trace])
  return (
    <>
      <path d={path} stroke="#182328" strokeWidth="3.5" opacity=".75" vectorEffect="non-scaling-stroke" />
      <path d={path} stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </>
  )
}

export function FrameView({
  pixels,
  pose,
  turn,
  view,
  line,
  error,
  updating,
  marks,
  movePoint,
  simulator,
}: {
  pixels: Pixels | null
  pose: PhotoPose
  marks: PairResidualRow[]
  /** Drawn in place of the terrain, when the reviewer asks for it. */
  simulator?: ReactNode
  movePoint?: (id: string, pixel: [number, number]) => void
  turn: (angles: CameraAngles) => void
  view?: (Extract<TerrainResponse, { kind: 'view' }> & { pose: PhotoPose }) | null
  line?: Trace
  error?: string
  updating: boolean
}) {
  const [mode, setMode] = useState<SharedCompareMode>('blend')
  const [against, setAgainst] = useState<'terrain' | 'simulator'>('terrain')
  const drawn = against === 'simulator' && !!simulator
  const comparison = usePhotoComparison()
  const [on, setOn] = useState(initial)
  const touch = useMediaQuery('(pointer: coarse)')
  const current = view && sameCamera(view.pose, pose)
  const stale = !current || updating
  const described = { ridge: current && !stale ? view.ridge : undefined, line }
  const hasPairs = !!marks.length
  const paired = hasPairs && on.points
  const scene: PhotoScene = {
    camera: pose,
    live: false,
    askOnTouch: true,
    turn,
    view: drawn ? (
      simulator
    ) : view ? (
      <div className={cn('absolute inset-0', stale && 'opacity-35')}>
        <Picture pixels={view.model} />
      </div>
    ) : null,
    guides: (
      <>
        <svg width="100%" height="100%" viewBox={'0 0 ' + pose.width + ' ' + pose.height} fill="none" aria-hidden>
          {layers.map(({ id, color }) => {
            const trace = described[id]
            return on[id] && trace ? <Outline key={id} trace={trace} color={color} /> : null
          })}
        </svg>
        {paired && <PairMarks size={pose} marks={marks} lineColour={pairColor} onMove={movePoint} />}
      </>
    ),
  }
  const hint =
    mode === 'blink'
      ? 'Hold the button or B to reveal the ' + (drawn ? 'simulator.' : 'terrain.')
      : mode === 'swipe'
        ? 'Drag the divider to compare the ridge.'
        : comparison.zoomed
          ? 'Fit the view to turn the camera.'
          : touch
            ? 'Press Turn, then drag to align the ridge.'
            : 'Drag to turn the camera. Scroll to zoom.'
  return (
    <>
      <div className="ms-match-stage relative min-h-48 flex-1" data-testid="trip-frame-comparison">
        <PhotoStage
          className="absolute inset-0"
          label={'the film frame and the ' + (drawn ? 'simulator' : 'terrain')}
          testId="trip-frame"
          mode={mode}
          size={pose}
          comparison={comparison}
          scene={scene}
          photo={
            pixels ? (
              <Picture pixels={pixels} />
            ) : (
              <div className="grid h-full place-items-center text-xs">
                {error ? 'Frame unavailable' : 'Reading frame…'}
              </div>
            )
          }
        />
        <PhotoLayersButton on={layers.filter(({ id }) => on[id] && described[id]).length + Number(paired)}>
          <LayerList
            subject="the frame"
            groups={[
              {
                id: 'outlines',
                title: 'Frame guides',
                items: [
                  ...layers.map(({ id, label, source, color }) =>
                    photoLayerItem({
                      id,
                      label,
                      source,
                      symbol: { label, kind: 'line', layers: [{ color, width: 2 }] },
                      unavailable: described[id] ? undefined : id === 'ridge' ? 'Drawing terrain' : 'Search to read',
                    }),
                  ),
                  ...(hasPairs
                    ? [
                        photoLayerItem({
                          id: 'points',
                          label: 'Paired points',
                          source: 'Your frame marks and projected map pins.',
                          symbol: { label: 'Paired points', kind: 'line', layers: [{ color: pairColor, width: 2 }] },
                        }),
                      ]
                    : []),
                ],
              },
            ]}
            visibility={on}
            onChange={(id, visible) => setOn((prev) => ({ ...prev, [id]: visible }))}
            onReset={() => setOn(initial)}
          />
        </PhotoLayersButton>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {simulator && (
          <SegmentedControl<'terrain' | 'simulator'>
            label="Compare the film with"
            size="sm"
            fullWidth={false}
            value={against}
            onChange={(next) => {
              // The point of the simulator view is to see both pictures whole.
              if (next === 'simulator' && mode === 'blend') setMode('side')
              setAgainst(next)
            }}
            options={[
              { value: 'terrain', label: 'Terrain' },
              { value: 'simulator', label: 'Simulator' },
            ]}
          />
        )}
        <CompareModes<never> mode={mode} onMode={setMode} comparison={comparison} />
        <CompareSettings comparison={comparison} blink={mode === 'blink'} blend={mode === 'blend'} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span role="status">{error || (stale ? 'Drawing terrain…' : hint)}</span>
        {layers.map(
          ({ label, id, color }) =>
            on[id] &&
            described[id] && (
              <span key={id} className="flex items-center gap-1">
                <i aria-hidden className="inline-block h-0.5 w-5" style={{ background: color }} />
                {label}
              </span>
            ),
        )}
        {paired && (
          <span className="flex items-center gap-1">
            <i aria-hidden className="inline-block h-0.5 w-5" style={{ background: pairColor }} />
            Paired points
          </span>
        )}
      </div>
    </>
  )
}
