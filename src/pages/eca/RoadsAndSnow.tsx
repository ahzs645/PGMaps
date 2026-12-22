import { useEffect } from 'react'
import { useAtom } from '@effect/atom-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { useRead } from '@/lib/state/web/hooks'
import { indicators, PROTOCOL, SNOW_GUIDE, SNOW_WEIGHT, snowWeighted, type Level } from './ground'
import type { Transfer } from './model'
import type { Scenario } from './room'
import { cutsOf, groundAtom, groundOfAtom } from './state/assessment'

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const muted = 'text-xs leading-5 text-muted-foreground'
const TONE = { Low: 'neutral', Moderate: 'warning', High: 'danger' } satisfies Record<Level, BadgeTone>

/** The watershed's roads, its stream crossings, and its ECA with the high ground counted more. */
export function RoadsAndSnow({ scenario, year, block }: { scenario: Scenario; year: number; block?: Transfer }) {
  const { basin } = scenario
  const [of, ask] = useAtom(groundOfAtom)
  const read = useRead(groundAtom)
  const current = of?.basin === basin && of.block === block
  useEffect(() => {
    if (!current) ask({ basin, block })
  }, [current, ask, basin, block])
  const figures = read.data?.of.basin === basin && read.data.of.block === block ? read.data.figures : undefined
  if (!figures)
    return read.error && current && !read.loading ? (
      <InlineAlert tone="error">
        {read.error}{' '}
        <Button size="sm" variant="outline" onClick={read.retry}>
          Try again
        </Button>
      </InlineAlert>
    ) : (
      <InlineAlert loading>Reading this watershed’s roads, streams and heights…</InlineAlert>
    )
  const { roads, high, readOn } = figures
  return (
    <div className="space-y-5">
      <section className="space-y-2" aria-label="Roads and streams">
        <h2 className="flex items-center gap-1 font-semibold">
          Roads and streams
          <InfoTip label="About roads and streams">
            <span className="block">
              Mapped roads and forest tenure roads, open or not, and every mapped stream, read {readOn}. Roads for your
              planned blocks are not added.
            </span>
            <span className="block">
              Some permitted roads were never built and some are closed, so check them on the ground. The classes are
              the province’s for the interior
              {basin.ref ? ', with the tighter road classes for a sensitive watershed' : ''}.{' '}
              <a className="underline" href={PROTOCOL} target="_blank" rel="noreferrer">
                Aquatic ecosystems protocol, 2020
              </a>
            </span>
          </InfoTip>
        </h2>
        <dl className="divide-y divide-border border-y border-border text-sm">
          {indicators(roads, basin.ha, Boolean(basin.ref)).map((row) => (
            <div key={row.id} className="flex items-center justify-between gap-3 py-2" data-indicator={row.id}>
              <dt className="min-w-0">
                {row.label}
                <span className={'block ' + muted}>
                  {row.total} · low under {row.classes[0]}, high over {row.classes[1]}
                </span>
              </dt>
              <dd className="shrink-0 text-right tabular-nums">
                <strong className="block">
                  {row.value.toFixed(2)} <span className="text-xs font-normal">{row.unit}</span>
                </strong>
                <Badge tone={TONE[row.level]} size="sm">
                  {row.level}
                </Badge>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="space-y-2" aria-label="High ground and snow">
        <h2 className="flex items-center gap-1 font-semibold">
          High ground and snow
          <InfoTip label="About high ground and snow">
            <span className="block">
              Snow high in a watershed melts together and feeds the spring peak. The 1995 watershed guidebook counts
              clearing {SNOW_WEIGHT} times where it is above the height that 60% of the watershed is over.{' '}
              <a className="underline" href={SNOW_GUIDE} target="_blank" rel="noreferrer">
                1995 guidebook
              </a>
            </span>
            <span className="block">
              Later guidance leaves both the height and the weight to a hydrologist. Orders do not count this way, so
              never hold this figure against an order’s limit.
            </span>
          </InfoTip>
        </h2>
        {!high ? (
          <p className={muted}>The heights could not be read for all of this watershed.</p>
        ) : high.line === null ? (
          <p className="text-sm">
            This watershed rises only {whole.format(high.highest - high.lowest)} m, too little to split. All of it
            counts the same.
          </p>
        ) : (
          <Weighted scenario={scenario} year={year} block={block} high={{ ...high, line: high.line }} />
        )}
      </section>
    </div>
  )
}

function Weighted({
  scenario,
  year,
  block,
  high,
}: {
  scenario: Scenario
  year: number
  block?: Transfer
  high: Parameters<typeof snowWeighted>[2] & { line: number }
}) {
  const cuts = cutsOf(block)
  const aboveOf = (cut?: Transfer['geometry']) =>
    cut ? (high.above[scenario.basin.rows.length + cuts.indexOf(cut)] ?? 0) : 0
  const { before, percent } = snowWeighted(scenario, year, high, aboveOf, block?.geometry)
  const clearing = Boolean(block && scenario.mapped?.ha)
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
        {[
          ['High ground starts at', `${whole.format(high.line)} m`],
          ['Baseline, weighted', before.toFixed(2) + '%'],
          ...(clearing
            ? [
                ['With clearing, weighted', percent.toFixed(2) + '%'],
                ['This block on high ground', whole.format(100 * aboveOf(block?.geometry)) + '%'],
              ]
            : []),
        ].map(([k, v]) => (
          <div key={k}>
            <div className={muted}>{k}</div>
            <strong className="text-lg tabular-nums">{v}</strong>
          </div>
        ))}
      </div>
      <p className={muted}>
        The watershed runs from {whole.format(high.lowest)} to {whole.format(high.highest)} m. The guidebook asks for a
        look at the stream channels from about 30%.
        {!clearing && ' Hectares typed in have no place on the map, so they are not weighted.'}
      </p>
    </>
  )
}
