import { useId, useMemo, type ReactNode } from 'react'
import { ChevronDown, Eye, EyeOff, RotateCcw, ScanLine, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect, NumberField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { attributeLabel, availableAttributes, continuous, type Attribute, type Range } from './attributes'
import { ACTION, Interval, PaletteControls, Section, SELECT } from './DisplayControls'
import { LOW_SCORE, SURFACES, type SurfaceField } from './sceneData'
import { num } from './viewState'
import type { SceneController } from './useScene'

function Options({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group/display border-b text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5 font-semibold hover:bg-muted">
        <SlidersHorizontal className="size-3.5 text-muted-foreground" />
        {label}
        <ChevronDown className="ml-auto size-4 group-open/display:rotate-180" />
      </summary>
      <div className="space-y-3 px-4 pb-4">{children}</div>
    </details>
  )
}

function PointSettings({ c }: { c: SceneController }) {
  const { channel, model, cloud, patch, s, filter } = c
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
    <>
      <Section title="Colour by">
        <StyledSelect
          className={SELECT + ' w-full'}
          aria-label="Point colour"
          value={s.attribute}
          onChange={(e) => c.attribute(e.target.value as Attribute)}
        >
          {availableAttributes(cloud, model).map((k) => (
            <option key={k} value={k}>
              {attributeLabel(cloud, k)}
            </option>
          ))}
        </StyledSelect>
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
      </Section>
      {(!cloud.local || cloud.local.segments) && (
        <Section title={cloud.local ? 'Segment field' : 'Segmentation'}>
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
          <div className="flex gap-2">
            <Button
              variant={channel.key === 'instance' ? 'secondary' : 'outline'}
              size="field"
              touchSize="default"
              className={ACTION + ' flex-1'}
              onClick={() => c.attribute('instance')}
            >
              Segments
            </Button>
            {model.semantic && (
              <Button
                variant={channel.key === 'semantic' ? 'secondary' : 'outline'}
                size="field"
                touchSize="default"
                className={ACTION + ' flex-1'}
                onClick={() => c.attribute('semantic')}
              >
                Classes
              </Button>
            )}
          </div>
          <ToggleRow
            tone="teal"
            active={f.assigned}
            onClick={() => filter({ assigned: !f.assigned })}
            label="Only assigned returns"
          />
        </Section>
      )}
    </>
  )
}

function GridSettings({ c }: { c: SceneController }) {
  const { s, cloud, patch, grid, values, gridDomain } = c
  const voxels = s.mode === 'voxels'
  if (!grid || !values) return null
  return (
    <>
      <Section title={voxels ? 'Voxel size' : 'Surface cells'}>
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
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {num(grid.counts.length)} occupied {voxels ? 'voxels' : 'cells'} in the filtered{' '}
          {cloud.local ? 'file' : cloud.sourceCount > cloud.ids.length ? 'sample' : 'core'}.{' '}
          {voxels ? num(grid.negative) + ' returns below 0 m excluded.' : 'Cells with no returns are blank.'}
        </p>
      </Section>
      {gridDomain && (
        <Section title={voxels ? 'Returns per voxel' : SURFACES[s.surface]}>
          <PaletteControls
            s={s}
            patch={patch}
            values={values}
            domain={gridDomain}
            unit={voxels || s.surface === 'count' ? '' : 'm'}
          />
        </Section>
      )}
      <div className="border-b bg-muted/40 px-4 py-3 text-[11px] leading-relaxed text-muted-foreground">
        {cloud.local
          ? 'Calculated from the displayed file sample. '
          : cloud.tiles
            ? 'Calculated here from the display sample. Full-run metrics are in the Tiles view.'
            : cloud.sourceCount > cloud.ids.length
              ? 'Calculated from the loaded root sample. '
              : 'Calculated from selected core returns. '}
        {!voxels &&
          s.surface === 'terrain' &&
          ' Terrain uses the mean of elevation minus normalized height in each cell.'}
        {!voxels && s.surface === 'max' && ' A maximum can include structures and outliers.'}
      </div>
    </>
  )
}

export function ScenePanel({ c, onSection }: { c: SceneController; onSection: () => void }) {
  const { s, cloud, patch, filter } = c
  const f = s.filters
  const { section } = f
  const domain = useMemo<Range>(() => [Math.floor(cloud.heightRange[0]), Math.ceil(cloud.heightRange[1])], [cloud])
  const isPoints = s.mode === 'points'
  return (
    <div className="pb-2">
      {cloud.local && (
        <div className="border-b bg-muted/40 px-4 py-2 text-xs leading-relaxed">
          <p className="truncate font-medium" title={cloud.label}>
            {cloud.label}
          </p>
          {cloud.local.normalized
            ? 'Normalized height'
            : 'Relative to lowest Z · ' + num(cloud.local.originZ, 3) + ' m'}
          <p className="text-muted-foreground">
            {num(cloud.ids.length)} of {num(cloud.sourceCount)} source returns
          </p>
        </div>
      )}
      {isPoints ? <PointSettings c={c} /> : <GridSettings c={c} />}
      <Section
        title="Filter returns"
        action={
          <Button
            variant="ghost"
            size="2xs"
            className="gap-1 px-1 text-[11px] text-teal-800 dark:text-teal-300"
            onClick={c.resetFilters}
          >
            <RotateCcw className="!size-3" />
            Clear all
          </Button>
        }
      >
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
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Point-view filters still apply. Use Clear all to include every return.
          </p>
        )}
      </Section>
      <Section title="Cross-section" action={<ScanLine className="size-4 text-muted-foreground" />}>
        <SegmentedControl
          label="Section direction"
          size="sm"
          value={section?.axis ?? 'off'}
          onChange={(v) => c.changeSection(v === 'off' ? null : v)}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'x', label: cloud.crs ? 'N–S' : 'Along Y' },
            { value: 'y', label: cloud.crs ? 'E–W' : 'Along X' },
          ]}
        />
        {section && (
          <>
            <NumericRangeField
              label={section.axis === 'x' ? (cloud.crs ? 'Easting' : 'X') : cloud.crs ? 'Northing' : 'Y'}
              value={section.center}
              min={0}
              max={cloud.size}
              step={0.5}
              unit="m"
              onChange={(center) => filter({ section: { ...section, center } })}
            />
            <NumericRangeField
              label="Band width"
              min={0.5}
              max={cloud.size}
              step={0.5}
              unit="m"
              value={section.width}
              onChange={(width) => filter({ section: { ...section, width } })}
            />
            <Button
              variant="outline"
              size="field"
              touchSize="default"
              className={ACTION + ' w-full'}
              onClick={() => {
                patch({ projection: 'orthographic' })
                c.setCamera({ azimuth: section.axis === 'x' ? 90 : 0, elevation: 0, zoom: 1, panX: 0, panY: 0 })
              }}
            >
              View from the side
            </Button>
          </>
        )}
        <Button size="sm" variant="outline" className="w-full text-xs" onClick={onSection}>
          <ScanLine className="size-4" /> Open linked profile
        </Button>
      </Section>
      <Options label="Display settings">
        {isPoints && (
          <>
            <SegmentedControl
              label="Camera projection"
              value={s.projection}
              onChange={(projection) => patch({ projection })}
              size="sm"
              options={[
                { value: 'orthographic', label: 'Orthographic' },
                { value: 'perspective', label: 'Perspective' },
              ]}
            />
            <NumericRangeField
              label="Point size"
              min={0}
              max={8}
              step={0.25}
              display={s.size ? s.size + ' px' : 'Auto'}
              value={s.size}
              onChange={(size) => patch({ size })}
            />
            <SegmentedControl
              label="Point shape"
              value={s.shape}
              onChange={(shape) => patch({ shape })}
              size="sm"
              options={[
                { value: 'circle', label: 'Circles' },
                { value: 'square', label: 'Squares' },
              ]}
            />
            <label className="flex items-center justify-between gap-2">
              Draw limit
              <StyledSelect
                value={s.budget}
                className={SELECT}
                onChange={(e) => patch({ budget: Number(e.target.value) })}
              >
                {[25000, 50000, 100000, 750000].map((n) => (
                  <option key={n} value={n}>
                    {n === 750000 ? 'All loaded' : num(n)}
                  </option>
                ))}
              </StyledSelect>
            </label>
          </>
        )}
        <ToggleRow tone="teal" active={s.edl} onClick={() => patch({ edl: !s.edl })} label="Eye-dome lighting" />
        {s.edl && (
          <NumericRangeField
            label="Edge shading"
            min={0.25}
            max={4}
            step={0.25}
            display={s.strength + '×'}
            value={s.strength}
            onChange={(strength) => patch({ strength })}
          />
        )}
        <SegmentedControl
          label="Scene background"
          value={s.snow ? 'winter' : s.light ? 'light' : 'dark'}
          onChange={(v) => patch({ light: v === 'light', snow: v === 'winter' })}
          size="sm"
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
            { value: 'winter', label: 'Snow' },
          ]}
        />
        <ToggleRow tone="teal" active={s.grid} onClick={() => patch({ grid: !s.grid })} label="10 m grid" />
        <ToggleRow
          tone="teal"
          active={s.hull}
          onClick={() => patch({ hull: !s.hull })}
          label="Convex hull of loaded returns"
        />
        {s.snow && (
          <p className="text-[11px] text-muted-foreground">
            Decorative snowflakes stay out of exports and measurements.
          </p>
        )}
        {c.backdrop && <p className="text-[11px] text-muted-foreground">{c.backdrop.note}</p>}
      </Options>
    </div>
  )
}
