import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Crosshair, ScanLine, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { attributeLabel, availableAttributes, continuous, resolveRamp, valueText, type Attribute } from '../attributes'
import { ACTION, ScaleBar, SELECT } from '../DisplayControls'
import { LOW_SCORE, NO_FILTERS, selectRows } from '../sceneData'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { ReturnPlot } from './ReturnPlot'
import { adjustBand, bandLimits, sectionFrame, type Band } from './projection'

const metres = (value: number) => num(value, 2) + ' m'
const zLabel = ({ cloud }: SceneController) => (cloud.local && !cloud.local.normalized ? 'Z above minimum' : 'Height')

function SectionKey({ c }: { c: SceneController }) {
  const { s, channel, model } = c
  const range = c.pointRange
  const scale = useMemo(
    () => (continuous(channel) ? resolveRamp(range, s.ramp, s.reverse) : null),
    [channel, range, s.ramp, s.reverse],
  )
  if (scale)
    return (
      <div className="w-40 max-w-full [@container(min-width:620px)]:w-56">
        <ScaleBar
          domain={range}
          gradient={scale.gradient}
          format={(v) => num(v, 3) + (channel.unit ? ' ' + channel.unit : '')}
        />
      </div>
    )
  if (channel.categories)
    return (
      <div className="flex max-h-20 flex-wrap gap-x-3 gap-y-1 overflow-y-auto text-[11px]">
        {channel.categories
          .filter((cat) => !s.filters.hidden.includes(cat.id))
          .map((cat) => (
            <span key={cat.id} className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full" style={{ background: cat.color }} />
              {cat.name}
            </span>
          ))}
      </div>
    )
  if (channel.key === 'colorId') return <span>{model.label} · Display colour groups · Grey marks background</span>
  if (channel.key === 'instance')
    return (
      <span>
        {model.label} · Grey marks unassigned returns
        {c.canDimScores && s.dimLowScores && ' · Dark grey marks scores ≤ ' + LOW_SCORE}
      </span>
    )
  return <span>Recorded RGB · 8 bit</span>
}

function OtherFilters({ c, band }: { c: SceneController; band: Band }) {
  const { height, field, segment, assigned, hidden, tile } = c.s.filters
  const filters = [
    height && zLabel(c) + ' ' + height.join('–') + ' m',
    field && c.channel.label + ' ' + field.join('–'),
    segment !== null && 'Segment #' + segment,
    assigned && 'Assigned only',
    hidden.length > 0 && hidden.length + ' hidden classes',
    tile !== null && 'Tile ' + tile,
  ].filter(Boolean)
  if (!filters.length) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 border-t bg-muted/40 px-3 py-1">
      <span>Point filters · {filters.join(' · ')}</span>
      <Button
        variant="ghost"
        size="field"
        touchSize="default"
        className={ACTION}
        onClick={() => c.patch({ filters: { ...NO_FILTERS, section: band }, fit: false })}
      >
        Clear point filters
      </Button>
    </div>
  )
}

function Inspection({ c, band, onPick }: { c: SceneController; band: Band; onPick: (row: number | null) => void }) {
  const { picked, selection, cloud, channel, model } = c
  const xyz = cloud.positions
  if (picked === null)
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="text-muted-foreground">Pick a coloured return in either view.</p>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          disabled={!selection.rows.length}
          onClick={() => onPick(selection.rows.find((row) => xyz[row * 3 + 2] === selection.bounds?.[5]) ?? null)}
        >
          <Crosshair />
          Highest return
        </Button>
      </div>
    )
  const k = picked * 3
  const cross = xyz[k + (band.axis === 'x' ? 0 : 1)]
  const outside = Math.abs(cross - band.center) > band.width / 2
  const details = []
  if (!cloud.local || cloud.local.segments) {
    const instance = model.instance[picked]
    details.push(model.label + (instance < 0 ? ' · Unassigned' : ' #' + instance))
  }
  if (!['height', 'instance', 'east', 'north'].includes(channel.key))
    details.push(channel.label + ' ' + valueText(channel, picked, cloud))
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <div className="space-y-0.5 tabular-nums" role="status" aria-label="Section inspection">
        <div className="flex flex-wrap gap-x-2">
          <strong>Return {num(cloud.ids[picked])}</strong>
          <span>
            {cloud.crs ? 'E' : 'X'} {metres(xyz[k])} · {cloud.crs ? 'N' : 'Y'} {metres(xyz[k + 1])} · {zLabel(c)}{' '}
            {num(xyz[k + 2], 3)} m
          </span>
        </div>
        <div className="text-[11px] text-muted-foreground">
          {details.join(' · ')}
          {!selection.visible[picked] && (
            <strong className="text-amber-700 dark:text-amber-300">
              {details.length ? ' · ' : ''}
              {outside ? 'Outside band' : 'Filtered out'}
            </strong>
          )}
        </div>
      </div>
      {outside && (
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          onClick={() => c.filter({ section: adjustBand(band, 'move', cross, cloud.size) })}
        >
          Centre on return
        </Button>
      )}
      <Button size="icon-field" variant="ghost" aria-label="Clear section pick" onClick={() => onPick(null)}>
        <X />
      </Button>
    </div>
  )
}

/** A section and the 3D scene share one filter, one colour buffer and one source-row pick. */
export function SectionView({ c, onOpen3D }: { c: SceneController; onOpen3D?: () => void }) {
  const { s, cloud, channel, selection, model, changeSection } = c
  const [equal, setEqual] = useState(false)
  const band = s.filters.section
  // A link can open the tool without a band. Removing the band later is a choice, so leave it removed.
  const started = useRef(!!band)
  useEffect(() => {
    if (started.current) return
    started.current = true
    changeSection('y')
  }, [changeSection])
  if (!band || !c.colors)
    return (
      <div role="status" className="m-auto flex flex-col items-center gap-2 p-4 text-center text-xs">
        <p>{band ? 'The section shows the points layer, which is hidden.' : 'No section band is set.'}</p>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          onClick={() => (band ? c.showPoints() : changeSection('y'))}
        >
          {band ? 'Show points' : 'Add a section band'}
        </Button>
      </div>
    )

  const pick = (row: number | null) => {
    // The section uses all matching source rows, even when a 3D draw limit is active.
    c.setPicked(row)
    if (row !== null && cloud.tileIds && s.filters.tile === null) c.patch({ tile: cloud.tileIds[row] })
  }
  const { offset, size } = sectionFrame(cloud, band)
  const [low, high] = bandLimits({ ...band, center: band.center - offset }, size)
  const axisLabel = (axis: Band['axis']) =>
    cloud.crs ? (axis === 'x' ? 'Easting' : 'Northing') : axis === 'x' ? 'Local X' : 'Local Y'
  const label = axisLabel(band.axis)
  const orient = (axis: Band['axis']) => {
    if (axis === band.axis) return
    const i = axis === 'x' ? 0 : 1
    let center = band.center
    if (c.picked !== null && selection.visible[c.picked]) {
      center = cloud.positions[c.picked * 3 + i]
    } else if (c.boundary || cloud.detailTile || s.filters.segment !== null || s.filters.tile !== null) {
      const box = selectRows(cloud, channel, model, { ...s.filters, section: null }, c.boundary).bounds
      if (box) center = (box[i] + box[i + 3]) / 2
    }
    c.filter({ section: adjustBand({ ...band, axis }, 'move', center, cloud.size) })
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col [container-type:inline-size]">
      <section
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto overscroll-contain text-xs [@container(min-width:620px)]:flex-row"
        aria-label="Cross-section"
      >
        <aside className="shrink-0 space-y-3 border-b px-3 py-2.5 [@container(min-width:620px)]:w-[240px] [@container(min-width:620px)]:overflow-y-auto [@container(min-width:620px)]:border-b-0 [@container(min-width:620px)]:border-r [@container(min-width:900px)]:w-[320px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <ScanLine className="size-4 text-teal-600" />
              Section band
            </h2>
            <SegmentedControl
              label="Section direction"
              size="sm"
              fullWidth={false}
              value={band.axis}
              options={[
                { value: 'y', label: cloud.crs ? 'E–W' : 'Along X' },
                { value: 'x', label: cloud.crs ? 'N–S' : 'Along Y' },
              ]}
              onChange={orient}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 [@container(min-width:620px)]:block [@container(min-width:620px)]:space-y-4">
            <ReturnPlot plan c={c} band={band} onPick={pick} />
            <div className="space-y-2 [@container(min-width:620px)]:space-y-3">
              <NumericRangeField
                label={label}
                value={band.center}
                min={offset}
                max={offset + size}
                step={0.25}
                display={metres(band.center)}
                className="space-y-1"
                inputClassName="h-4 accent-teal-600"
                onChange={(center) => c.filter({ section: { ...band, center } })}
              />
              <NumericRangeField
                label="Band width"
                value={band.width}
                min={0.5}
                max={size}
                step={0.5}
                display={metres(band.width)}
                className="space-y-1"
                inputClassName="h-4 accent-teal-600"
                onChange={(width) => c.filter({ section: { ...band, width } })}
              />
              <SegmentedControl
                label="Outside profile"
                size="sm"
                value={s.ghost ? 'dim' : 'hide'}
                options={[
                  { value: 'hide', label: 'Hide others' },
                  { value: 'dim', label: 'Dim' },
                ]}
                onChange={(v) => c.patch({ ghost: v === 'dim' })}
              />
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Drag the band to move it or a white grip to resize.
            <span className="hidden [@container(min-width:620px)]:inline">
              {' '}
              Tap outside to reposition. Arrow keys move the band. Hold Shift to resize.
            </span>
          </p>
        </aside>
        <div className="flex min-w-0 shrink-0 flex-col [@container(min-width:620px)]:flex-1 [@container(min-width:620px)]:overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div aria-live="polite" aria-atomic="true">
              <h3 className="font-semibold tabular-nums">
                {num(selection.rows.length)} {cloud.ids.length < cloud.sourceCount ? 'sampled ' : ''}returns
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {label} {num(offset + low, 2)}–{metres(offset + high)}
              </p>
            </div>
            <StyledSelect
              className={SELECT + ' max-w-[56%] max-sm:!text-xs'}
              aria-label="Section colour"
              value={channel.key}
              onChange={(e) => c.attribute(e.target.value as Attribute)}
            >
              {availableAttributes(cloud, model).map((key) => (
                <option key={key} value={key}>
                  {!cloud.crs && (key === 'east' || key === 'north')
                    ? axisLabel(key === 'east' ? 'x' : 'y')
                    : attributeLabel(cloud, key)}
                </option>
              ))}
            </StyledSelect>
          </div>
          <OtherFilters c={c} band={band} />
          <div className="relative flex min-h-[max(270px,35dvh)] shrink-0 flex-col bg-[#0b1821] pt-1 text-slate-100 [@container(min-width:620px)]:min-h-[268px] [@container(min-width:620px)]:flex-1">
            <ReturnPlot c={c} band={band} onPick={pick} equal={equal} />
            {!selection.rows.length && (
              <p className="pointer-events-none absolute inset-x-4 top-1/3 mx-auto w-fit rounded bg-slate-950/90 px-4 py-2 text-center">
                No matching returns. Move or widen the band.
              </p>
            )}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5">
              <SectionKey c={c} />
              <label className="inline-flex items-center gap-2 whitespace-nowrap text-[11px]">
                <input type="checkbox" checked={equal} onChange={(e) => setEqual(e.target.checked)} />
                Equal scales
              </label>
              {selection.bounds && (
                <span className="hidden text-[11px] tabular-nums text-slate-300 [@container(min-width:900px)]:inline">
                  {zLabel(c)} {num(selection.bounds[2], 2)} to {metres(selection.bounds[5])}
                </span>
              )}
            </div>
          </div>
          <div className="flex min-h-16 flex-wrap items-center justify-between gap-2 px-3 py-2">
            <Inspection c={c} band={band} onPick={pick} />
            {onOpen3D && (
              <Button
                size="field"
                touchSize="default"
                className={ACTION + ' bg-teal-700 text-white hover:bg-teal-800'}
                onClick={onOpen3D}
              >
                Open in 3D <ArrowUpRight />
              </Button>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
