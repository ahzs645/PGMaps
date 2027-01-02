import { hasTrees } from './cloud'
import { useId, useMemo } from 'react'
import { Eye, EyeOff, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect, NumberField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { continuous, type Range } from './attributes'
import { Interval, PaletteControls, SELECT } from './DisplayControls'
import { LOW_SCORE, SURFACES, type SurfaceField } from './sceneData'
import { num } from './viewState'
import type { SceneController } from './useScene'

const body = 'space-y-3 py-2 pr-1 text-xs'
const note = 'text-[11px] leading-relaxed text-muted-foreground'

/** Palette, range and categories of the returns. The toolbar chooses what colours them. */
export function PointSettings({ c }: { c: SceneController }) {
  const { channel, patch, s, filter } = c
  const scoreHint = useId()
  const f = s.filters
  const categories = channel.categories
  const totals = useMemo(() => {
    const counts = new Map<number, number>()
    if (categories || channel.key === 'instance')
      for (let i = 0; i < channel.values.length; i++) {
        const v = channel.values[i]
        counts.set(v, (counts.get(v) ?? 0) + 1)
      }
    return counts
  }, [categories, channel])
  return (
    <div className={body}>
      <p className="font-medium">{channel.label}</p>
      {continuous(channel) && (
        <PaletteControls
          domain={channel.domain}
          unit={channel.unit}
          values={channel.values}
          allowMask
          s={s}
          patch={patch}
        />
      )}
      {categories && (
        <div className="grid grid-cols-1 gap-1">
          {categories.map((cat) => {
            const active = !f.hidden.includes(cat.id),
              Icon = active ? Eye : EyeOff
            return (
              <ToggleRow
                key={cat.id}
                active={active}
                label={cat.name}
                className="gap-1.5 px-2 py-1.5"
                tone="teal"
                activeClassName="border-transparent bg-muted/50 text-foreground dark:bg-muted dark:text-foreground"
                leading={<span className="size-2.5 rounded-sm" style={{ background: cat.color }} />}
                trailing={
                  <span className="flex items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
                    {num(totals.get(cat.id) ?? 0)} <Icon className="size-3.5" />
                  </span>
                }
                onClick={() =>
                  filter({ hidden: active ? [...f.hidden, cat.id] : f.hidden.filter((v) => v !== cat.id) })
                }
              />
            )
          })}
        </div>
      )}
      {channel.key === 'instance' && (
        <div>
          <div className="flex items-center justify-between text-[11px]">
            <span>{num(totals.size - Number(totals.has(-1)))} sampled segments</span>
            <span>{num(totals.get(-1) ?? 0)} unassigned</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Nearby segments use different colours where possible. Colours repeat across the plot. Pick a return to
            isolate its segment. Grey marks unassigned returns.
          </p>
        </div>
      )}
      {c.canDimScores && (
        <div>
          <ToggleRow
            tone="teal"
            active={s.dimLowScores}
            label="Dim low scores"
            aria-describedby={scoreHint}
            leading={<span className="size-2.5 rounded-sm border border-white/40 bg-[#292929]" />}
            onClick={() => patch({ dimLowScores: !s.dimLowScores })}
          />
          <p id={scoreHint} className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Show each return with a ForestMamba score ≤ {LOW_SCORE} in dark grey. Tree acceptance stays unchanged.
          </p>
        </div>
      )}
      {channel.key === 'colorId' && (
        <p className="text-[11px] text-muted-foreground">
          The source uses repeated display groups. Grey marks unassigned returns. Select Tree segments to distinguish
          IDs.
        </p>
      )}
      {channel.key === 'score' && channel.domain[1] > 1 && (
        <p className="text-[11px] text-muted-foreground">Raw model scores include values above 1.</p>
      )}
      {channel.key === 'agreement' && (
        <p className="text-[11px] text-muted-foreground">
          Shows whether each model assigned a return to a segment. Their IDs are independent.
        </p>
      )}
      {['species', 'probability'].includes(channel.key) && (
        <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
          Experimental model output. Species IDs have no verified local interpretation. Grey means unavailable.
        </p>
      )}
      {channel.key === 'rgb' && (
        <p className="text-[11px] text-muted-foreground">Recorded colour, converted to 8 bits per channel.</p>
      )}
    </div>
  )
}

/** Cell size, measure and colours of the grid layer being styled. */
export function GridSettings({ c }: { c: SceneController }) {
  const { s, cloud, patch, grid, values, gridDomain } = c
  const voxels = s.mode === 'voxels'
  if (!grid || !values) return null
  return (
    <div className={body}>
      <SegmentedControl
        size="sm"
        value={String(s.cell)}
        label="Cell size"
        onChange={(v) => patch({ cell: Number(v), minimum: 1, scale: null })}
        options={[0.5, 1, 2, 5].map((n) => ({ value: String(n), label: n + ' m' }))}
      />
      {!voxels && (
        <>
          <StyledSelect
            aria-label="Surface attribute"
            value={s.surface}
            className={SELECT + ' w-full'}
            onChange={(e) => patch({ surface: e.target.value as SurfaceField, scale: null })}
          >
            {(Object.keys(SURFACES) as SurfaceField[])
              .filter((k) =>
                k === 'terrain' ? !!cloud.elevation && !cloud.local : k !== 'elevation' || !!cloud.elevation,
              )
              .map((k) => (
                <option key={k} value={k}>
                  {SURFACES[k]}
                </option>
              ))}
          </StyledSelect>
          {s.surface !== 'count' && (
            <SegmentedControl
              label="Surface display"
              size="sm"
              value={s.flat ? 'flat' : 'relief'}
              options={[
                { value: 'relief', label: 'Relief' },
                { value: 'flat', label: 'Flat' },
              ]}
              onChange={(v) => patch({ flat: v === 'flat' })}
            />
          )}
        </>
      )}
      <div className="flex items-center justify-between gap-2">
        <span>Minimum returns</span>
        <NumberField
          hideLabel
          label="Minimum returns per cell"
          fieldClassName="w-20"
          updateOn="commit"
          min={1}
          max={100000}
          step={1}
          inputClassName="h-8 md:text-xs"
          value={s.minimum}
          onValueChange={(v) => patch({ minimum: Math.round(v) })}
        />
      </div>
      <p className={note}>
        {num(grid.counts.length)} occupied {voxels ? 'voxels' : 'cells'} in the filtered{' '}
        {cloud.local ? 'file' : cloud.sourceCount > cloud.ids.length ? 'sample' : 'core'}.{' '}
        {voxels ? num(grid.negative) + ' returns below 0 m excluded.' : 'Cells with no returns are blank.'}
      </p>
      {gridDomain && (
        <div className="space-y-2">
          <p className="font-medium">{voxels ? 'Returns per voxel' : SURFACES[s.surface]}</p>
          <PaletteControls
            s={s}
            patch={patch}
            values={values}
            domain={gridDomain}
            unit={voxels || s.surface === 'count' ? '' : 'm'}
          />
        </div>
      )}
      <p className={note}>
        {cloud.local
          ? 'Calculated from the displayed file sample. '
          : cloud.tiles
            ? 'Calculated here from the display sample. Tile metrics in Raster layers use the full survey.'
            : cloud.sourceCount > cloud.ids.length
              ? 'Calculated from the loaded root sample. '
              : 'Calculated from selected core returns. '}
        {!voxels &&
          s.surface === 'terrain' &&
          ' Terrain uses the mean of elevation minus normalized height in each cell.'}
        {!voxels && s.surface === 'max' && ' A maximum can include structures and outliers.'}
      </p>
    </div>
  )
}

/** What the filters leave out, in a few words. Null when every return is included. */
export function filterSummary(c: SceneController) {
  const f = c.s.filters
  const on =
    f.height || f.section || f.hidden.length || f.assigned || f.field || f.segment !== null || f.tile !== null || f.box
  return on || c.boundary ? num(c.selection.rows.length) + ' match' : null
}

/** One selection of returns feeds the points and both grids made from them. */
export function FilterSettings({ c, onSection }: { c: SceneController; onSection?: () => void }) {
  const { s, cloud, patch, filter, model } = c
  const f = s.filters
  const { section } = f
  const domain = useMemo<Range>(() => [Math.floor(cloud.heightRange[0]), Math.ceil(cloud.heightRange[1])], [cloud])
  const isPoints = s.mode === 'points'
  return (
    <div className={body}>
      <Interval
        label={cloud.local && !cloud.local.normalized ? 'Z above minimum' : 'Height'}
        unit="m"
        step={0.1}
        domain={domain}
        value={f.height}
        onChange={(height) => filter({ height })}
        values={c.height.values}
      />
      <div className="flex gap-1">
        {[
          [0, 2],
          [2, 5],
          [5, domain[1]],
        ]
          .filter(([a, b]) => a < b && b <= domain[1])
          .map(([a, b]) => (
            <Button
              key={a}
              variant={f.height?.[0] === a && f.height?.[1] === b ? 'secondary' : 'outline'}
              size="xs"
              touchSize="default"
              className="flex-1 px-1 text-[11px]"
              onClick={() => filter({ height: [a, b] })}
            >
              {a === 5 ? '≥ 5' : a + '–' + b} m
            </Button>
          ))}
      </div>
      {isPoints && (
        <SegmentedControl
          label="Filtered context"
          size="sm"
          value={s.ghost ? 'dim' : 'hide'}
          onChange={(v) => patch({ ghost: v === 'dim' })}
          options={[
            { value: 'hide', label: 'Hide others' },
            { value: 'dim', label: 'Dim others' },
          ]}
        />
      )}
      {!isPoints && (f.hidden.length > 0 || f.assigned || f.field) && (
        <p className={note}>Point-view filters still apply. Use Clear all to include every return.</p>
      )}
      {hasTrees(cloud) && (
        <>
          {cloud.models.length > 1 && (
            <label className="block space-y-1">
              <span>Segments from</span>
              <StyledSelect
                className={SELECT + ' w-full'}
                aria-label="Segmentation model"
                value={model.id}
                onChange={(e) => c.changeModel(e.target.value)}
              >
                {cloud.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </StyledSelect>
            </label>
          )}
          <ToggleRow
            tone="teal"
            active={f.assigned}
            onClick={() => filter({ assigned: !f.assigned })}
            label="Only assigned returns"
          />
        </>
      )}
      {section && (
        <div className="flex items-center gap-1 rounded-md bg-muted/50 py-0.5 pl-2 pr-0.5">
          <button type="button" className="min-w-0 flex-1 truncate py-1 text-left hover:underline" onClick={onSection}>
            Cross-section · {num(section.width, 1)} m band
          </button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Remove the cross-section band"
            title="Include returns outside the cross-section"
            onClick={() => c.changeSection(null)}
          >
            <X />
          </Button>
        </div>
      )}
      <Button variant="outline" size="xs" touchSize="default" disabled={!filterSummary(c)} onClick={c.resetFilters}>
        <RotateCcw /> Clear all filters
      </Button>
    </div>
  )
}
