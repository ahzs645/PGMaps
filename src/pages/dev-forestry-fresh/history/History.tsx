import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { MapKey } from '@/components/ui/map-key'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import type { Site } from '../navigation'
import { Archive } from './Archive'
import {
  archiveUrl,
  gridClasses,
  gridScale,
  isBeetle,
  selectedGrid,
  seriesNames,
  type HistoryData,
  type Series,
  samplesByLayer,
} from './historyData'

export type { HistoryData } from './historyData'

type Props = { data: HistoryData; site: Site }
const siteLabel = { q: 'Quesnel', pg: 'Prince George' }

// These are fixed 100 × 100 source samples, drawn at native resolution. All
// years share one scale, and a year change never starts a network request.
function WindowGrid({ data, series, year, site }: Props & { series: Series; year: number }) {
  const { historical } = data
  const { width, height } = historical
  const area = historical.sites[site]
  const frame = selectedGrid(area, series, year)
  const ref = useRef<HTMLCanvasElement>(null)
  const cells = useMemo(() => frame && gridClasses(historical, series, frame), [historical, series, frame])
  useLayoutEffect(() => {
    const context = ref.current?.getContext('2d')
    if (!context || !cells) return
    const image = context.createImageData(width, height)
    const colours = gridScale(series).items.map(({ color }) => {
      const hex = parseInt(color.slice(1), 16)
      return [hex >> 16, (hex >> 8) & 255, hex & 255, 255]
    })
    cells.forEach((value, i) => {
      const hatch = (i + Math.floor(i / width)) % 4 === 0
      image.data.set(value ? colours[value - 1] : hatch ? [144, 161, 157, 255] : [204, 214, 212, 255], i * 4)
    })
    context.putImageData(image, 0, 0)
  }, [cells, width, height, series])
  if (!frame || !cells) return <InlineAlert tone="error">Grid unavailable for {siteLabel[site]}.</InlineAlert>
  const label = siteLabel[site] + ' · ' + area.name
  const coverage = formatNumber(frame.n) + ' of ' + formatNumber(width * height) + ' cells with data'
  return (
    <figure className="mx-auto w-full min-w-0 max-w-md space-y-2">
      <figcaption className="text-sm font-medium">{label}</figcaption>
      <canvas
        ref={ref}
        width={width}
        height={height}
        className="aspect-square w-full rounded-md border [image-rendering:pixelated]"
        role="img"
        aria-label={[label, seriesNames[series], frame.year, coverage].join(' · ')}
      />
      <p className="text-xs tabular-nums text-muted-foreground">{coverage}</p>
    </figure>
  )
}

export function History({ site, data }: Props) {
  const [series, setSeries] = useState<Series>('frames')
  const [year, setYear] = useState(2015)
  const [compare, setCompare] = useState(true)
  const preview = useRef<HTMLElement>(null)
  const samples = useMemo(() => samplesByLayer(data.historical.sites[site]), [data, site])
  const mortality = isBeetle(series)
  const units = mortality ? '%' : 'm³/ha'
  const selected = selectedGrid(data.historical.sites[site], series, year)
  const source = data.archive.find((row) => row.id === selected?.id)
  return (
    <div className="grid min-w-0 gap-4">
      <section
        ref={preview}
        tabIndex={-1}
        aria-label="Historical forest conditions"
        className="min-w-0 scroll-mt-20 space-y-4 rounded-lg border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Historical forest conditions</h2>
          <CheckboxField label="Compare both areas" checked={compare} onCheckedChange={setCompare} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 sm:items-center">
          <SelectField label="Historical layer" value={series} onChange={(e) => setSeries(e.target.value as Series)}>
            {Object.entries(seriesNames).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectField>
          {mortality ? (
            <NumericRangeField label="Year" className="text-sm" min={1999} max={2015} value={year} onChange={setYear} />
          ) : (
            <p className="text-sm text-muted-foreground">Vegetation Resources Inventory · October 2019</p>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {mortality
            ? 'Cumulative mountain pine beetle mortality since 1999. BCMPB v13 supports district or provincial interpretation. Individual cells and watersheds are unreliable at this scale.'
            : 'Net volume across species at 12.5 cm Interior utilization. Live and dead volumes have different coverage. Read each layer separately.'}
        </p>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              {seriesNames[series]} ({units}) · {mortality ? year : 2019}
            </p>
            {source && <ExternalLink href={archiveUrl(source)}>Original layer ZIP</ExternalLink>}
          </div>
          <MapKey legend={{ title: seriesNames[series], items: gridScale(series).items }} />
          <p className="text-xs text-muted-foreground">
            10 × 10 km · North up · One hectare per cell. Grey hatching marks missing data. Coverage changes between
            years.
          </p>
        </div>
        <div className={compare ? 'grid gap-4 sm:grid-cols-2' : undefined}>
          <WindowGrid data={data} site={site} series={series} year={year} />
          {compare && <WindowGrid data={data} site={site === 'q' ? 'pg' : 'q'} series={series} year={year} />}
        </div>
      </section>
      <Archive
        entries={data.archive}
        samples={samples}
        onPreview={(sample) => {
          setSeries(sample.series)
          if (isBeetle(sample.series)) setYear(sample.year)
          preview.current?.focus({ preventScroll: true })
          preview.current?.scrollIntoView({ block: 'start' })
        }}
      />
    </div>
  )
}
