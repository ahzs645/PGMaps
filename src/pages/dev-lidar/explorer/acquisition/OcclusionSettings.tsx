import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ACTION, Interval, ScaleBar } from '../DisplayControls'
import type { SceneExtras } from '../extras/useSceneExtras'
import { PlacementNote, takeCard, zoomTo } from '../structure/LayerFile'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { STATES } from './acquisition'
import { CLASS_LEGEND, FRACTION_SCALE } from './scene'

export function OcclusionSettings({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const { acquisition, occlusion: layer } = extras
  const { occlusionOptions: options, setOcclusion: patch, voxels, cell, placement, box, synthetic } = acquisition
  const grid = acquisition.source.file?.data.occlusion
  if (!options || !voxels || !grid || !placement) return null
  const { totals, cells } = voxels
  return (
    <>
      <PlacementNote
        c={c}
        synthetic={synthetic}
        placement={placement}
        onChange={acquisition.setChoice}
        onLook={box ? () => zoomTo(c, extras, box) : undefined}
      />
      <SegmentedControl
        label="Voxel colour"
        size="sm"
        options={[
          { value: 'state', label: 'Class' },
          { value: 'fraction', label: 'Blocked fraction' },
        ]}
        value={options.colour}
        onChange={(colour) => patch({ colour })}
      />
      {options.colour === 'fraction' && (
        <div className="space-y-1">
          <ScaleBar
            gradient={FRACTION_SCALE.gradient}
            domain={[0, 1]}
            format={(v) => num(v * 100, 2) + '%'}
            picked={cell === null ? null : cells[cell]?.fraction}
          />
          <p className="text-[11px] text-muted-foreground">Grey cells have no reported fraction.</p>
        </div>
      )}
      <div role="group" aria-label="Visible occlusion classes" className="space-y-1.5">
        {STATES.map((state) => {
          const item = CLASS_LEGEND[state]
          const hidden = options.hidden.includes(state)
          return (
            <ToggleRow
              key={state}
              active={!hidden}
              tone="teal"
              aria-label={'Show ' + item.label.toLowerCase() + ' cells'}
              label={item.label}
              description={item.detail}
              disabled={!totals[state]}
              className="px-2.5 py-1.5"
              leading={
                options.colour === 'state' && (
                  <span className="size-3 rounded-sm ring-1 ring-black/10" style={{ background: item.colour }} />
                )
              }
              trailing={<span className="tabular-nums">{num(totals[state])}</span>}
              onClick={() =>
                patch({ hidden: hidden ? options.hidden.filter((s) => s !== state) : [...options.hidden, state] })
              }
            />
          )
        })}
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Hit and empty voxels cover the returns, so they start hidden. Totals are for the whole file.
      </p>
      <Interval
        label="Blocked fraction"
        domain={[0, 1]}
        step={0.01}
        value={options.range}
        onChange={(range) => patch({ range })}
      />
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="tabular-nums text-muted-foreground">
          {num(cells.length)} of {num(grid.cells.length)} voxels · {num(grid.size, 3)} m
        </span>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          disabled={!cells.length}
          onClick={() => {
            layer.show(true)
            takeCard(c, extras)
            acquisition.pickCell(0)
          }}
        >
          Inspect first
        </Button>
      </div>
      {!cells.length && (
        <InlineAlert>
          No voxels match these filters.{' '}
          <TextButton onClick={() => patch({ hidden: [], range: null })}>Show all</TextButton>
        </InlineAlert>
      )}
      {!acquisition.solid && (
        <InlineAlert>
          Too many open faces to draw as cubes. Each voxel is a dot at its centre. Hide a class or narrow the range to
          get cubes.
        </InlineAlert>
      )}
    </>
  )
}
