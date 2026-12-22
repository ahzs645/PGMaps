import { useMemo, useState, type ReactNode } from 'react'
import { ScatterPlot } from '@pgmaps/geo-toolkit/visualizations/react'

import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import {
  VIDEO_RULE,
  SHRUB_CELL,
  bcShrubRule,
  fillToRecorded,
  findShrubs,
  isHeldOut,
  plotShrubPercent,
  scoreShrubRule,
  type ShrubGrid,
  type ShrubPlot,
  type ShrubPlots,
  type ShrubRule,
} from '@/lib/forestry/shrubs/findShrubs'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { GridPicture } from './dev-shrub-finder/GridPicture'
import { shrubGridAtom, shrubPlotsAtom } from './dev-shrub-finder/state/web'

const TITLE = 'Shrub finder'

type RuleChoice = 'bc' | 'video' | 'own'
type Rgb = readonly [number, number, number]

/** The pictures keep one light ground in both themes, so their colours are the same everywhere. */
const LOW: Rgb = [226, 223, 212]
const NO_READING: Rgb = [190, 190, 190]
const CELL_COLOURS: Record<number, Rgb> = {
  [SHRUB_CELL.none]: NO_READING,
  [SHRUB_CELL.low]: LOW,
  [SHRUB_CELL.tree]: [96, 104, 98],
  [SHRUB_CELL.laser]: [37, 125, 224],
  [SHRUB_CELL.green]: [244, 114, 48],
  [SHRUB_CELL.filled]: [0, 184, 148],
}
const css = (colour: Rgb) => `rgb(${colour.join(' ')})`

/** Low to high in one hue: pale ground to dark. */
const ramp = (share: number, low: Rgb, high: Rgb): Rgb => {
  const t = Math.min(1, Math.max(0, share))
  return [0, 1, 2].map((k) => Math.round(low[k] + (high[k] - low[k]) * t)) as unknown as Rgb
}
const TALLEST_SHADED = 10
const HEIGHT_HIGH: Rgb = [58, 38, 92]
const GREEN_LOW: Rgb = [236, 230, 214]
const GREEN_HIGH: Rgb = [0, 92, 40]

const points = (value: number) => value.toFixed(1)
const percent = (value: number) => `${Math.round(value)}%`

function Key({ colour, children }: { colour: Rgb; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="size-3 shrink-0 rounded-sm border border-border"
        style={{ background: css(colour) }}
        aria-hidden="true"
      />
      {children}
    </span>
  )
}

function RampKey({ from, to, low, high }: { from: string; to: string; low: Rgb; high: Rgb }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {from}
      <span
        className="h-3 w-20 rounded-sm border border-border"
        style={{ background: `linear-gradient(to right, ${css(low)}, ${css(high)})` }}
        aria-hidden="true"
      />
      {to}
    </span>
  )
}

function Step({ title, children, legend }: { title: string; children: ReactNode; legend: ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col rounded-lg border bg-card p-3">
      <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption>
      <div className="flex flex-1 items-center rounded-md bg-muted/40 p-2">{children}</div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{legend}</div>
    </figure>
  )
}

function RuleSlider({
  label,
  value,
  shown,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string
  value: number
  shown: string
  min: number
  max: number
  step: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted-foreground">{shown}</span>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next]) => onChange(next)}
      />
    </div>
  )
}

function Pictures({ grid, plot, rule, fill }: { grid: ShrubGrid; plot: ShrubPlot; rule: ShrubRule; fill: boolean }) {
  const found = useMemo(() => {
    const first = findShrubs(grid, rule)
    return fill ? fillToRecorded(grid, first, plot.recordedPercent) : first
  }, [grid, rule, fill, plot.recordedPercent])
  const colours = useMemo(
    () => ({
      height: (index: number) =>
        Number.isFinite(grid.heights[index])
          ? ramp(Math.sqrt(grid.heights[index] / TALLEST_SHADED), LOW, HEIGHT_HIGH)
          : NO_READING,
      green: (index: number) => ramp((grid.ndvi[index] - 0.2) / 0.7, GREEN_LOW, GREEN_HIGH),
      cells: (index: number) => CELL_COLOURS[found.cells[index]],
    }),
    [grid, found],
  )
  return (
    <>
      <div className="grid gap-3 md:grid-cols-3">
        <Step
          title="1. How high the laser saw"
          legend={<RampKey from="Ground" to={`${TALLEST_SHADED} m and up`} low={LOW} high={HEIGHT_HIGH} />}
        >
          <GridPicture grid={grid} colour={colours.height} label="Height above ground in each 1 metre cell" />
        </Step>
        <Step
          title="2. How green the satellite saw"
          legend={<RampKey from="Bare" to="Dense leaf" low={GREEN_LOW} high={GREEN_HIGH} />}
        >
          <GridPicture grid={grid} colour={colours.green} label="Infrared greenness, from 10 metre pixels" />
        </Step>
        <Step
          title="3. Shrubs found"
          legend={
            <>
              <Key colour={CELL_COLOURS[SHRUB_CELL.laser]}>Shrub by height</Key>
              {rule.greenNdvi !== null && <Key colour={CELL_COLOURS[SHRUB_CELL.green]}>Low but green</Key>}
              {fill && <Key colour={CELL_COLOURS[SHRUB_CELL.filled]}>Filled in</Key>}
              <Key colour={CELL_COLOURS[SHRUB_CELL.tree]}>Tree</Key>
              <Key colour={LOW}>Low ground</Key>
            </>
          }
        >
          <GridPicture
            grid={grid}
            colour={colours.cells}
            label={`Shrubs found on ${percent(found.shrubPercent)} of the polygon`}
          />
        </Step>
      </div>
      <StatGroup
        variant="tiles"
        columns={4}
        aria-label="This polygon"
        items={[
          { label: 'Found', value: percent(found.shrubPercent), note: 'of the polygon is shrub' },
          { label: 'Inventory', value: percent(plot.recordedPercent), note: `recorded ${plot.referenceYear ?? ''}` },
          {
            label: 'Low but green',
            value: percent(found.greenPercent),
            note: rule.greenNdvi === null ? 'step not used' : 'added by step 2',
          },
          { label: 'Filled in', value: percent(found.filledPercent), note: fill ? 'to reach the record' : 'not used' },
        ]}
      />
    </>
  )
}

function Score({
  data,
  ruleFor,
  selected,
}: {
  data: ShrubPlots
  ruleFor: (plot: ShrubPlot) => ShrubRule
  selected: number
}) {
  const held = useMemo(() => data.plots.filter(isHeldOut), [data])
  const score = scoreShrubRule(held, ruleFor, data)
  const at = (plot: ShrubPlot) => ({
    x: plot.recordedPercent,
    y: plotShrubPercent(plot, ruleFor(plot), data),
    name: `${plot.area} ${plot.id}`,
  })
  const comparisons = [
    { name: 'This rule', score },
    { name: 'BC rule', score: scoreShrubRule(held, (plot) => bcShrubRule(plot.recordedHeightMeters), data) },
    {
      name: 'Laser step alone, 0.5–5 m',
      score: scoreShrubRule(held, () => ({ ...VIDEO_RULE, greenNdvi: null }), data),
    },
    { name: 'Video’s rule, with the green step', score: scoreShrubRule(held, () => VIDEO_RULE, data) },
  ]
  if (!score) return null
  return (
    <section className="grid gap-4 rounded-lg border bg-card p-4 lg:grid-cols-2" aria-labelledby="shrub-score">
      <div>
        <h2 id="shrub-score" className="text-lg font-semibold">
          Does it agree with the inventory?
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {held.length} polygons near Revelstoke, Golden and Squamish that had no part in choosing the BC rule. On the
          line, the rule finds what the inventory recorded. It tells thick shrub from thin; among tall shrub alone, or
          low shrub alone, it does no better than a guess.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Rule</th>
                <th className="py-1 pr-3 text-right font-medium">Typical miss</th>
                <th className="py-1 pr-3 text-right font-medium">Lean</th>
                <th className="py-1 text-right font-medium">Correlation</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {comparisons.map((row) => (
                <tr key={row.name} className="border-t">
                  <th className="py-1.5 pr-3 text-left font-normal">{row.name}</th>
                  <td className="py-1.5 pr-3 text-right">{row.score && points(row.score.meanMiss)}</td>
                  <td className="py-1.5 pr-3 text-right">
                    {row.score && `${row.score.bias > 0 ? '+' : ''}${points(row.score.bias)}`}
                  </td>
                  <td className="py-1.5 text-right">{row.score?.correlation.toFixed(2)}</td>
                </tr>
              ))}
              <tr className="border-t text-muted-foreground">
                <th className="py-1.5 pr-3 text-left font-normal">Guessing the middle value every time</th>
                <td className="py-1.5 pr-3 text-right">{points(score.guessMiss)}</td>
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          In percentage points of cover. The inventory’s own figure is an interpreter’s estimate from air photos, often
          years apart from the laser, so part of every miss is the record’s.
        </p>
      </div>
      <ScatterPlot
        height={320}
        label="Shrub found by this rule against the shrub the inventory recorded, by polygon"
        series={[
          { color: '#257de0', points: held.filter((plot) => plot.id !== selected).map(at) },
          { color: '#f47230', points: held.filter((plot) => plot.id === selected).map(at) },
        ]}
        extent={[0, 100, 0, 100]}
        identityLine
        radius={5}
        opacity={0.8}
        xAxis={{ label: 'Recorded by the inventory, %' }}
        yAxis={{ label: 'Found, %', width: 48 }}
        renderTooltip={(point) => (
          <div className="rounded border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-sm">
            <div className="font-medium">{point.name}</div>
            <div>
              Recorded {percent(point.x)}, found {percent(point.y)}
            </div>
          </div>
        )}
      />
    </section>
  )
}

function Finder({ data }: { data: ShrubPlots }) {
  const examples = useMemo(() => data.examples.flatMap((id) => data.plots.find((plot) => plot.id === id) ?? []), [data])
  const [id, setId] = useState(examples[0].id)
  const [choice, setChoice] = useState<RuleChoice>('bc')
  const [own, setOwn] = useState<ShrubRule>(VIDEO_RULE)
  const [fill, setFill] = useState(false)
  const plot = examples.find((entry) => entry.id === id) ?? examples[0]
  const ruleFor = (entry: ShrubPlot) =>
    choice === 'bc' ? bcShrubRule(entry.recordedHeightMeters) : choice === 'video' ? VIDEO_RULE : own
  const rule = ruleFor(plot)
  const picture = useRead(shrubGridAtom(plot.id))
  // Moving a slider starts from whatever rule is on.
  const change = (patch: Partial<ShrubRule>) => {
    setOwn({ ...rule, ...patch })
    setChoice('own')
  }
  return (
    <div className="space-y-4">
      <section className="grid gap-4 rounded-lg border bg-card p-4 md:grid-cols-3" aria-label="Example and rule">
        <SelectField label="Example" value={String(plot.id)} onChange={(event) => setId(Number(event.target.value))}>
          {examples.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {`${entry.area} · ${entry.cover === 'ST' ? 'tall' : 'low'} shrub, ${entry.recordedPercent}% · ${(entry.cells / 1e4).toFixed(1)} ha`}
            </option>
          ))}
        </SelectField>
        <div className="space-y-1.5 md:col-span-2">
          <span className="text-sm font-medium">Rule</span>
          <SegmentedControl<RuleChoice>
            label="Rule"
            value={choice}
            onChange={(next) => {
              if (next === 'own') setOwn(rule)
              setChoice(next)
            }}
            options={[
              { value: 'bc', label: 'Fitted to BC' },
              { value: 'video', label: 'Video’s rule' },
              { value: 'own', label: 'Your own' },
            ]}
          />
        </div>
        <RuleSlider
          label="Shrub starts at"
          value={rule.floorMeters}
          shown={`${rule.floorMeters.toFixed(2)} m`}
          min={0.25}
          max={2}
          step={0.25}
          onChange={(floorMeters) => change({ floorMeters })}
        />
        <RuleSlider
          label="Trees start at"
          value={Math.min(15, rule.ceilingMeters)}
          shown={`${rule.ceilingMeters.toFixed(2)} m`}
          min={2.5}
          max={15}
          step={0.25}
          onChange={(ceilingMeters) => change({ ceilingMeters })}
        />
        <RuleSlider
          label="Green counts from"
          value={rule.greenNdvi ?? 0.6}
          shown={rule.greenNdvi === null ? 'not used' : `NDVI ${rule.greenNdvi.toFixed(1)}`}
          min={0.4}
          max={0.8}
          step={0.1}
          disabled={rule.greenNdvi === null}
          onChange={(value) => change({ greenNdvi: Math.round(value * 10) / 10 })}
        />
        <div className="flex flex-wrap gap-x-6 gap-y-2 md:col-span-3">
          <CheckboxField
            label="Add low ground that is green"
            checked={rule.greenNdvi !== null}
            onCheckedChange={(checked) => change({ greenNdvi: checked ? 0.6 : null })}
          />
          <CheckboxField
            label="Fill in up to the inventory’s percentage, tallest low ground first"
            checked={fill}
            onCheckedChange={setFill}
          />
        </div>
      </section>
      {picture.data ? (
        <Pictures grid={picture.data} plot={plot} rule={rule} fill={fill} />
      ) : picture.loading ? (
        <InlineAlert loading>Loading example…</InlineAlert>
      ) : (
        <InlineAlert tone="error" title="Could not load this example">
          <p className="mb-2 break-words">{picture.error}</p>
          <Button size="xs" variant="outline" onClick={picture.retry}>
            Try again
          </Button>
        </InlineAlert>
      )}
      <Score data={data} ruleFor={ruleFor} selected={plot.id} />
    </div>
  )
}

function Lab() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const plots = useRead(shrubPlotsAtom)
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/25">
      <div className="mx-auto max-w-screen-xl pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] md:pt-6">
        <ToolPageHeader
          title={TITLE}
          back={<ForestryBackLink variant="text" />}
          description="The forest inventory says how much of a polygon is shrub, not where. This finds where, from laser heights and satellite infrared, on real BC ground."
        />
        {plots.data ? (
          <Finder data={plots.data} />
        ) : plots.loading ? (
          <InlineAlert loading>Loading examples…</InlineAlert>
        ) : (
          <InlineAlert tone="error" title="Could not load the examples">
            <p className="mb-2 break-words">{plots.error}</p>
            <Button size="xs" variant="outline" onClick={plots.retry}>
              Try again
            </Button>
          </InlineAlert>
        )}
        <footer className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-xs text-muted-foreground">
          <span>
            After liam_rex’s TerraTrace, day 54. Laser: HRDEM 1 m, NRCan. Infrared: Copernicus Sentinel-2. Inventory: BC
            VRI.
          </span>
          <ExternalLink href="https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc">
            Open Government Licence – BC
          </ExternalLink>
          <ExternalLink href="https://open.canada.ca/en/open-government-licence-canada">
            Open Government Licence – Canada
          </ExternalLink>
        </footer>
      </div>
    </div>
  )
}

export default function DevShrubFinder() {
  return (
    <ToolState>
      <Lab />
    </ToolState>
  )
}
