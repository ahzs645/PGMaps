import { useMemo, useState } from 'react'
import { ArrowUpRight, Download, Grid3X3 } from 'lucide-react'
import { numericDomain, resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { IMAGERY_CHOICES } from '@/components/ui/imagery-basemap'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { InfoTip } from '@/components/ui/info-tip'
import { downloadText } from '@/lib/download'
import { NAZKO, type Cloud } from './cloud'
import type { Basemap } from '../basemaps'
import { ACTION, Interval, ScaleBar, SELECT } from './DisplayControls'
import { TileMap } from './TileMap'
import { publicPlot } from './overview/location/site'
import {
  displayTileValue,
  formatTileValue,
  TILE_METRICS,
  tileValue,
  type TilePair,
  type TileMetric,
} from './tileMetrics'
import type { SceneController } from './useScene'
import type { TileMode } from './viewState'

const GROUPS = [...new Set(TILE_METRICS.map((m) => m.group))]
const tileScale = (values: (number | null)[], difference: boolean) => {
  const [low, high] = numericDomain(values, [0.05, 0.95]) ?? [0, 1]
  const span = Math.max(-low, high)
  return resolveContinuousScale({
    domain: difference ? [-span, span] : [low, high],
    colors: difference
      ? ['#8c50aa', '#c193e4', '#f3eee7', '#50c9b4', '#08796c']
      : ['#302770', '#3865a1', '#168f9b', '#54c886', '#e8e878'],
  })
}
export function downloadPairs(pairs: TilePair[], cloud: Pick<Cloud, 'id' | 'crs' | 'source'>) {
  const rows = pairs.flatMap(({ fm, sat }) =>
    [fm, sat].map((p, i) => ({
      model: i ? 'SegmentAnyTree' : 'ForestMamba',
      crs: 'EPSG:' + cloud.crs,
      tile_size_m: 20,
      ...p,
      source: '3Dtrees ' + (cloud.id === NAZKO ? '3794' : cloud.id) + ' · Irwin · doi.org/' + cloud.source,
    })),
  )
  downloadText(
    toCsv(Object.keys(rows[0]), rows, { quote: 'needed' }),
    cloud.id + '-' + pairs.length + '-tiles-fm-sat.csv',
    'text/csv',
  )
}
interface TileWorkbenchProps {
  c: SceneController
  detail?: (tile: number) => void
  attach: () => void
}

/** Online context is opt-in for each plot, even when a different survey covers the same ground. */
export function TileWorkbench(props: TileWorkbenchProps) {
  const { cloud } = props.c
  return (
    <TileComparison
      key={JSON.stringify([cloud.id, cloud.source, cloud.detailTile, cloud.origin, publicPlot(cloud)])}
      {...props}
    />
  )
}

function TileComparison({ c, detail, attach }: TileWorkbenchProps) {
  const { s, cloud, patch } = c
  const pairs = cloud.tiles!
  const [basemap, setBasemap] = useState<Basemap>('none')
  const m = TILE_METRICS.find((metric) => metric.key === s.metric)!
  const comparison: TileMode = m.modelDependent ? s.compare : 'fm'
  const mask = s.tileRange
  const selected = pairs[s.tile - 1]
  const values = useMemo(() => pairs.map((pair) => tileValue(pair, m.key, comparison)), [pairs, m, comparison])
  const displayed = useMemo(() => values.map((v) => displayTileValue(m.key, v)), [values, m])
  const domain = useMemo(() => numericDomain(displayed), [displayed])
  const scale = useMemo(() => tileScale(values, comparison === 'delta'), [values, comparison])
  const colors = useMemo(
    () =>
      values.map((value, i) => {
        const v = displayed[i]
        return mask && v !== null && (v < mask[0] || v > mask[1]) ? '#203446' : scale.colorForValue(value)
      }),
    [displayed, mask, scale, values],
  )
  const show = (v: number | null) => formatTileValue(m.key, v, comparison)
  const choose = (metric: TileMetric) => {
    if (metric !== s.metric) patch({ metric, tileRange: null })
  }
  const fm = pairs.reduce((sum, p) => sum + (p.fm.n_trees ?? 0), 0),
    sat = pairs.reduce((sum, p) => sum + (p.sat.n_trees ?? 0), 0)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
      <aside
        className="order-2 shrink-0 border-r bg-background md:order-1 md:w-[296px] md:overflow-auto xl:w-[320px]"
        aria-label="Tile metrics"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-background px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Grid3X3 className="size-4 text-teal-600" />
            Tile {s.tile} · 20 × 20 m
          </h3>
          <span className="text-xs text-muted-foreground">{selected.fm.edge_tile ? 'Plot edge' : 'Interior'}</span>
        </div>
        {GROUPS.map((group) => (
          <section key={group} className="border-b px-2.5 py-3">
            <h4 className="mb-1 px-2 text-3xs font-semibold uppercase tracking-wider text-muted-foreground">{group}</h4>
            {TILE_METRICS.filter((metric) => metric.group === group).map((metric) => {
              const mode = metric.modelDependent ? s.compare : 'fm'
              return (
                <div key={metric.key} className="flex items-center">
                  <button
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-muted aria-pressed:bg-teal-50 aria-pressed:font-semibold aria-pressed:text-teal-900 dark:aria-pressed:bg-teal-900 dark:aria-pressed:text-teal-50"
                    aria-pressed={s.metric === metric.key}
                    onClick={() => choose(metric.key)}
                  >
                    <span>{metric.label}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatTileValue(metric.key, tileValue(selected, metric.key, mode), mode)}
                    </span>
                  </button>
                  <InfoTip label={'About ' + metric.label}>{metric.description}</InfoTip>
                </div>
              )
            })}
          </section>
        ))}
      </aside>
      <div className="order-1 flex min-w-0 shrink-0 flex-col md:order-2 md:flex-1 md:overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <StyledSelect
            aria-label="Mapped metric"
            value={s.metric}
            className={SELECT + ' max-w-full flex-1 md:max-w-[260px]'}
            onChange={(e) => choose(e.target.value as TileMetric)}
          >
            {GROUPS.map((group) => (
              <optgroup key={group} label={group}>
                {TILE_METRICS.filter((x) => x.group === group).map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </StyledSelect>
          {publicPlot(cloud) && (
            <StyledSelect
              aria-label="Tile basemap"
              value={basemap}
              className={SELECT + ' md:order-last md:ml-auto'}
              onChange={(e) => setBasemap(e.target.value as Basemap)}
            >
              <option value="none">Offline grid</option>
              {IMAGERY_CHOICES.map(({ value, name }) => (
                <option value={value} key={value}>
                  {name} · online
                </option>
              ))}
            </StyledSelect>
          )}
          {m.modelDependent ? (
            <SegmentedControl
              label="Tile comparison"
              fullWidth={false}
              size="sm"
              value={comparison}
              options={[
                { value: 'fm', label: 'ForestMamba' },
                { value: 'sat', label: 'SegmentAnyTree' },
                { value: 'delta', label: 'FM − SAT' },
              ]}
              onChange={(compare) => {
                if (compare !== s.compare) patch({ compare, tileRange: null })
              }}
            />
          ) : (
            <span className="text-xs text-muted-foreground">Shared by both models</span>
          )}
        </div>
        <div className="flex flex-col md:min-h-[380px] md:flex-1 xl:flex-row">
          <div className="flex h-[min(46dvh,96vw)] min-h-72 flex-col bg-[#0b1821] text-slate-200 md:h-auto md:flex-1">
            <div className="min-h-0 flex-1">
              <TileMap
                cloud={cloud}
                crs={cloud.crs}
                pairs={pairs}
                metric={m.key}
                mode={comparison}
                colors={colors}
                selected={s.tile}
                onSelect={(tile) => {
                  if (tile === s.tile) return
                  // Preserve the selection buffer when a map click only changes the inspected tile.
                  patch(s.filters.tile === null ? { tile } : { tile, filters: { ...s.filters, tile } })
                }}
                basemap={basemap}
              />
            </div>
            <div className="mx-auto w-full max-w-md shrink-0 px-5 pb-3 pt-1">
              <div className="mb-1 flex items-center justify-between text-xs">
                <strong>{m.label}</strong>
                <span>
                  {comparison === 'delta' ? 'FM − SAT' : m.modelDependent ? comparison.toUpperCase() : 'Both models'}
                </span>
              </div>
              <ScaleBar domain={[...scale.domain]} gradient={scale.gradient} format={show} />
            </div>
          </div>
          <section
            className="flex shrink-0 flex-col gap-4 p-4 text-xs xl:w-[282px] xl:overflow-y-auto"
            aria-label="Selected tile"
          >
            <div>
              <p className="mb-1 text-3xs font-semibold uppercase tracking-widest text-teal-700 dark:text-teal-300">
                Tile {s.tile} · {selected.fm.edge_tile ? 'Plot edge' : 'Interior'}
              </p>
              <h3 className="font-medium">{m.label}</h3>
              <strong className="my-1 block text-3xl font-semibold tracking-tight tabular-nums">
                {show(tileValue(selected, m.key, comparison))}
              </strong>
              <p className="leading-relaxed text-muted-foreground">{m.description}</p>
            </div>
            {m.modelDependent && (
              <dl className="space-y-1.5">
                {(['fm', 'sat', 'delta'] as const).map((v) => (
                  <div className="flex items-center justify-between gap-2" key={v}>
                    <dt>{v === 'fm' ? 'ForestMamba' : v === 'sat' ? 'SegmentAnyTree' : 'FM − SAT'}</dt>
                    <dd className="font-medium tabular-nums">
                      {formatTileValue(m.key, tileValue(selected, m.key, v), v)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <Button size="sm" onClick={() => c.showTile(s.tile)} className="bg-teal-700 text-white hover:bg-teal-800">
              Inspect tile {s.tile} in 3D <ArrowUpRight />
            </Button>
            {cloud.id === NAZKO && (
              <Button
                variant="outline"
                size="sm"
                className="-mt-2"
                onClick={() => (detail ? detail(s.tile) : attach())}
              >
                {detail ? 'Open detailed sample · Tile ' + s.tile : 'Attach survey for more detail…'}
              </Button>
            )}
            <p className="-mt-2 text-2xs leading-relaxed text-muted-foreground">
              These metrics use the full run. Counts use apex location. The 3D sample can include parts of neighbouring
              crowns.
            </p>
            {domain && domain[0] < domain[1] && (
              <details open={mask ? true : undefined}>
                <summary className="cursor-pointer font-medium">Filter tile values{mask ? ' · active' : ''}</summary>
                <div className="mt-2">
                  <Interval
                    label="Visible values"
                    domain={domain}
                    value={mask}
                    step={10 ** -m.precision}
                    unit={m.unit === '%' && comparison === 'delta' ? 'pp' : m.unit}
                    onChange={(tileRange) => patch({ tileRange })}
                  />
                </div>
              </details>
            )}
            <div className="space-y-1 border-t pt-3 text-2xs leading-relaxed text-muted-foreground">
              <strong className="text-xs text-foreground">All {pairs.length} tiles</strong>
              <p>
                FM accepted {fm} trees and SAT accepted {sat}. Their difference alone does not establish accuracy.
              </p>
              <p>
                Colour limits use the 5th and 95th percentiles. Differences use a symmetric range. Labels retain
                original values.
              </p>
            </div>
            <Button size="sm" variant="outline" className={ACTION} onClick={() => downloadPairs(pairs, cloud)}>
              <Download />
              Both models · CSV
            </Button>
          </section>
        </div>
      </div>
    </div>
  )
}
