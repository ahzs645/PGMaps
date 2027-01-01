import { useMemo, type ReactNode } from 'react'
import { Link2 } from 'lucide-react'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ScaleBar, SELECT } from '../../DisplayControls'
import { TileMap } from '../../TileMap'
import { TILE_METRICS, TILE_SIZE_M, formatTileValue, tileValue, type TileMetric } from '../../tileMetrics'
import type { TileMode } from '../../viewState'
import type { SurveyPair } from './dateData'
import { useDateChoice } from './dateSession'
import { acceptanceTotals, dateTileScale, formatDifference, tileDifference, type MatchedTiles } from './dateTiles'
import { SIDES, YEARS } from './Distribution'
import { SurveyHeading } from './SurveyHeading'

const GROUPS = [...new Set(TILE_METRICS.map((m) => m.group))].map((group) => ({
  title: group,
  metrics: TILE_METRICS.filter((m) => m.group === group),
}))
const MODELS = [
  { value: 'fm', label: 'ForestMamba' },
  { value: 'sat', label: 'SegmentAnyTree' },
  { value: 'delta', label: 'FM − SAT' },
] as const
const modelName = (mode: TileMode) => MODELS.find((m) => m.value === mode)!.label

function GridNotes({ data }: { data: MatchedTiles }) {
  const limits = data.grids.map((grid) => {
    const limit = grid[0].fm.metric_height_upper_m
    return grid.every((row) => row.fm.metric_height_upper_m === limit) ? limit : null
  })
  return (
    <div className="grid shrink-0 gap-x-6 gap-y-3 border-b px-3 py-3 text-xs sm:px-5 lg:grid-cols-[auto_1fr]">
      <table className="text-right tabular-nums">
        <caption className="pb-1 text-left font-semibold">Accepted trees across all 16 tiles</caption>
        <thead className="text-[11px] text-muted-foreground">
          <tr>
            <th scope="col" className="text-left font-medium">
              Survey
            </th>
            <th scope="col" className="pl-2 font-medium">
              ForestMamba
            </th>
            <th scope="col" className="pl-2 font-medium">
              SegmentAnyTree
            </th>
            <th scope="col" className="whitespace-nowrap pl-2 font-medium">
              FM − SAT
            </th>
          </tr>
        </thead>
        <tbody>
          {SIDES.map((side) => {
            const { fm, sat, delta } = acceptanceTotals(data.grids[side])
            return (
              <tr key={side} className="border-t">
                <th scope="row" className="py-1 text-left font-medium">
                  {YEARS[side]}
                </th>
                <td>{formatTileValue('n_trees', fm)}</td>
                <td>{formatTileValue('n_trees', sat)}</td>
                <td className="font-medium">{formatDifference('n_trees', delta)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
        <p>
          These values come from <strong className="text-foreground">full survey runs</strong>. Each model screens its
          own segments and assigns trees by apex. Field counts and tree identities are unverified.
        </p>
        <p>
          Grid corners agree within 1 mm. This checks tile coordinates only. Flight alignment remains unverified, and
          the surveys cannot establish a thinning effect.
        </p>
        <p>
          Voxel height limits affect the available voxel count, occupied share and vertical complexity.
          {limits.every((limit) => limit !== null) && (
            <>
              {' '}
              The limits are {formatTileValue('metric_height_upper_m', limits[0])} in 2024 and{' '}
              {formatTileValue('metric_height_upper_m', limits[1])} in 2025.
            </>
          )}
        </p>
      </div>
    </div>
  )
}

interface InspectorProps {
  data: MatchedTiles
  tile: number
  select: (tile: number) => void
  metric: TileMetric
  choose: (key: TileMetric) => void
  model: TileMode
}

function TileInspector({ data, tile, select, metric, choose, model }: InspectorProps) {
  const rows = data.grids.map((grid) => grid[tile - 1])
  return (
    <aside
      aria-label="Matched tile measurements"
      className="flex max-h-[400px] min-h-0 min-w-0 flex-col border-b bg-background text-xs lg:max-h-none lg:border-l"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <StyledSelect
          aria-label="Selected tile on both dates"
          value={tile}
          onChange={(e) => select(Number(e.target.value))}
          className={SELECT + ' font-medium touch:min-h-10'}
        >
          {data.grids[0].map(({ fm }) => (
            <option key={fm.tile_id} value={fm.tile_id}>
              Tile {fm.tile_id} · {fm.edge_tile ? 'Edge' : 'Interior'}
            </option>
          ))}
        </StyledSelect>
        <span className="text-muted-foreground">
          {TILE_SIZE_M} × {TILE_SIZE_M} m · {TILE_METRICS.length} metrics
        </span>
      </div>
      <div className="overflow-y-auto">
        <table className="w-full text-right text-[11px] leading-4 tabular-nums">
          <caption className="sr-only">
            Full-run values for tile {tile}. Choose a measurement to map it on both dates.
          </caption>
          <thead className="sticky top-0 z-10 bg-background text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium" scope="col">
                Measurement
              </th>
              {YEARS.map((year) => (
                <th key={year} className="px-2 font-medium" scope="col">
                  {year}
                </th>
              ))}
            </tr>
          </thead>
          {GROUPS.map((group) => (
            <tbody key={group.title}>
              <tr>
                <th scope="rowgroup" colSpan={3} className="bg-muted/80 px-3 py-1.5 text-left font-semibold">
                  {group.title}
                  {group.metrics[0].modelDependent ? ' · ' + modelName(model) : ''}
                </th>
              </tr>
              {group.metrics.map((m) => {
                const mode = m.modelDependent ? model : 'fm'
                return (
                  <tr
                    key={m.key}
                    className={
                      metric === m.key
                        ? 'bg-teal-50 font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-50'
                        : 'hover:bg-muted/40'
                    }
                  >
                    <th scope="row" className={metric === m.key ? 'text-left font-semibold' : 'text-left font-normal'}>
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left hover:underline touch:min-h-10"
                        aria-label={'Map ' + m.label}
                        aria-pressed={metric === m.key}
                        onClick={() => choose(m.key)}
                      >
                        {m.label}
                      </button>
                    </th>
                    {rows.map((row, i) => (
                      <td key={i} className="whitespace-nowrap px-2">
                        {formatTileValue(m.key, tileValue(row, m.key, mode), mode)}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      </div>
    </aside>
  )
}

export function TileComparison({
  pair,
  data,
  children,
}: {
  pair: SurveyPair
  data: MatchedTiles
  children: ReactNode
}) {
  const [tile, select] = useDateChoice('tile', 6)
  const [metric, choose] = useDateChoice('metric', 'n_trees')
  const [model, changeModel] = useDateChoice('model', 'fm')
  const m = TILE_METRICS.find((x) => x.key === metric)!
  const mode = m.modelDependent ? model : 'fm'
  const { scale, values, colors } = useMemo(() => dateTileScale(data, metric, mode), [data, metric, mode])
  const show = (v: number | null) => (mode === 'delta' ? formatDifference(metric, v) : formatTileValue(metric, v, mode))
  const difference = tileDifference(values[0][tile - 1], values[1][tile - 1])
  return (
    <>
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2 text-xs sm:px-4">
        {children}
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Link2 aria-hidden className="size-3.5" />
          Linked tiles
        </span>
        <div className="flex max-w-full flex-wrap items-center gap-2 lg:ml-auto">
          <StyledSelect
            aria-label="Structural measurement"
            value={metric}
            className={SELECT + ' max-w-full touch:min-h-10'}
            onChange={(e) => choose(e.target.value as TileMetric)}
          >
            {GROUPS.map((group) => (
              <optgroup key={group.title} label={group.title}>
                {group.metrics.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </StyledSelect>
          {m.modelDependent ? (
            <SegmentedControl
              label="Tile model for both dates"
              options={MODELS}
              size="sm"
              value={model}
              onChange={changeModel}
              fullWidth={false}
              className="max-w-full [&_button]:px-1.5 [&_button]:text-[11px] sm:[&_button]:px-2 sm:[&_button]:text-xs"
            />
          ) : (
            <span className="text-muted-foreground">Shared by both models</span>
          )}
        </div>
      </header>
      <div className="grid shrink-0 lg:min-h-[400px] lg:flex-1 lg:grid-cols-[minmax(0,1fr)_355px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_385px]">
        <div className="flex min-w-0 flex-col bg-[#0b1821] text-xs text-white">
          <div className="grid min-h-0 flex-1 grid-rows-2 gap-px bg-slate-600 sm:grid-cols-2 sm:grid-rows-1">
            {SIDES.map((side) => {
              const { record, cloud } = pair.samples[side]
              return (
                <section
                  key={side}
                  aria-label={record.stage + ' tile values'}
                  className="flex h-[310px] min-h-0 min-w-0 flex-col bg-[#102534] sm:h-[370px] lg:h-auto"
                >
                  <div className="shrink-0 space-y-1 px-3 py-2">
                    <SurveyHeading record={record} side={side} />
                    <div className="flex justify-between gap-2 text-[11px] text-slate-300">
                      <span>
                        Tile {tile} · {m.label}
                      </span>
                      <strong className="whitespace-nowrap text-xs tabular-nums text-white">
                        {show(values[side][tile - 1])}
                      </strong>
                    </div>
                  </div>
                  <div className="min-h-0 flex-1">
                    <TileMap
                      pairs={data.grids[side]}
                      crs={cloud.crs}
                      metric={metric}
                      mode={mode}
                      colors={colors[side]}
                      selected={tile}
                      onSelect={select}
                      basemap="none"
                    />
                  </div>
                </section>
              )
            })}
          </div>
          <div className="shrink-0 space-y-1.5 bg-[#102534] px-3 py-2.5 sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <div className="min-w-[160px] max-w-xs flex-1">
                {scale ? <ScaleBar domain={[...scale.domain]} gradient={scale.gradient} format={show} /> : 'No data'}
              </div>
              <div role="status" className="flex items-baseline gap-2 tabular-nums">
                <span className="text-[11px] text-slate-300">
                  Tile {tile} · 2025 − 2024{mode === 'delta' ? ' in model gap' : ''}
                </span>
                <strong className="text-base">{formatDifference(metric, difference)}</strong>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300">
              {m.description}
              {m.unit === '%' ? ' Differences are in percentage points (pp).' : ''}
            </p>
          </div>
        </div>
        <TileInspector data={data} tile={tile} select={select} metric={metric} choose={choose} model={model} />
      </div>
      <GridNotes data={data} />
    </>
  )
}
