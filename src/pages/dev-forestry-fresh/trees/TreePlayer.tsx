import { memo, useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InsetBox } from '@/components/ui/inset-box'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { TextButton } from '@/components/ui/text-button'
import { quesnelCrownUrl } from '@/pages/dev-lidar/inventory/property/quesnelLink'
import { Stand } from './Stand'
import { decimal, elapsed, type Routes, type TreeCase, type TreeRun, type View } from './replay'

const lanes = [
  ['H1', 'Feller', '#37856b'],
  ['H2', 'Skidder', '#3288a8'],
  ['H3', 'Processor', '#b86d2f'],
  ['H4', 'Loader', '#8b71b1'],
  ['T-01', 'Truck 1', '#819447'],
  ['T-02', 'Truck 2', '#819447'],
]

// The diagram and cursor change on every frame. The machine duty intervals stay fixed.
const Activities = memo(function Activities({ run }: { run: TreeRun }) {
  const all = [...run.events, ...run.truck_events]
  return lanes.map(([id, label, colour]) => {
    const events = all.filter((e) => e.machine === id)
    if (!events.length) return null
    return (
      <div key={id} className="relative h-5">
        <span className="absolute right-full top-0 mr-3 whitespace-nowrap text-xs leading-5">{label}</span>
        <div className="absolute inset-x-0 top-1 h-3 overflow-hidden rounded-sm bg-muted">
          {events.map((e, i) => (
            <span
              key={i}
              title={`${e.type.replace(/_/g, ' ')} · ${elapsed(e.start_s)}–${elapsed(e.end_s)}`}
              className="absolute inset-y-0 min-w-px"
              style={{
                backgroundColor: colour,
                left: (e.start_s / run.makespan_s) * 100 + '%',
                width: ((e.end_s - e.start_s) / run.makespan_s) * 100 + '%',
              }}
            />
          ))}
        </div>
      </div>
    )
  })
})

interface PlayerProps {
  data: TreeCase
  run: TreeRun
  view: View
  routes: Routes
  speed: number
  selected: string
  onSelect: (id: string) => void
  quesnel: boolean
}

const TreeSelect = memo(SelectField)
const frameSeconds = 6

export function TreePlayer({ data, run, view, routes, speed, selected, onSelect, quesnel }: PlayerProps) {
  const cuts = useMemo(() => new Map(run.trees.map((t) => [t.tree_id, t])), [run])
  const options = useMemo(
    () =>
      data.trees.map((t) => (
        <option key={t.tree_id} value={t.tree_id}>
          {t.tree_id}
        </option>
      )),
    [data.trees],
  )
  const lastFrame = Math.ceil(run.makespan_s / frameSeconds)
  const [focused, setFocused] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [frame, setFrame] = useState(0)
  const seconds = Math.min(run.makespan_s, frame * frameSeconds)
  const tree = data.trees.find((t) => t.tree_id === selected) ?? data.trees[0]
  const cut = cuts.get(tree.tree_id)
  const inspect = useCallback(
    (id: string) => {
      setPlaying(false)
      onSelect(id)
    },
    [onSelect],
  )
  return (
    <div className="min-w-0 space-y-3">
      <InsetBox padding="sm" className="space-y-2">
        <Stand
          data={data}
          run={run}
          seconds={seconds}
          focused={focused}
          view={view}
          routes={routes}
          selected={tree.tree_id}
          onSelect={inspect}
          cuts={cuts}
        />
        <div className="px-1 pb-1">
          <PlaybackControls
            frame={frame}
            frameCount={lastFrame + 1}
            playing={playing}
            loop={false}
            intervalMs={(1000 * frameSeconds) / speed}
            onPlayingChange={setPlaying}
            onFrameChange={setFrame}
            label="Harvest replay"
            frameLabel={`${elapsed(seconds)} / ${elapsed(run.makespan_s)} min`}
          />
        </div>
      </InsetBox>
      <InsetBox padding="lg" className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <TreeSelect
            label="Inspect tree"
            fieldClassName="flex-1 basis-52"
            value={tree.tree_id}
            onValueChange={inspect}
          >
            {options}
          </TreeSelect>
          <Button size="field" variant="outline" aria-pressed={focused} onClick={() => setFocused(!focused)}>
            {focused ? 'Show whole stand' : 'Zoom to tree'}
          </Button>
          {quesnel && (
            <Button size="field" variant="outline" asChild>
              <Link to={quesnelCrownUrl(tree.x, tree.y)}>View crown in LiDAR</Link>
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
          <strong>{tree.species_code}</strong>
          <span>{decimal(tree.dbh_cm)} cm DBH</span>
          <span>{decimal(tree.height_m)} m tall</span>
          {cut ? (
            <TextButton
              onClick={() => {
                setPlaying(false)
                setFrame(Math.ceil(cut.processed_s / frameSeconds))
              }}
            >
              Jump to cut at {elapsed(cut.processed_s)}
            </TextButton>
          ) : (
            <strong>Retained</strong>
          )}
        </div>
      </InsetBox>
      <InsetBox padding="lg" className="space-y-1">
        <h3 className="text-sm font-semibold">Machine activity</h3>
        <div className="relative ml-20">
          <Activities run={run} />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground"
            style={{ left: (seconds / run.makespan_s) * 100 + '%' }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Gaps show time with no recorded task. The cursor follows the replay.
        </p>
      </InsetBox>
    </div>
  )
}
