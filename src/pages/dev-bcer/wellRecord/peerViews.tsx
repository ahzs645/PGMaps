import { CheckCircle2, Circle } from 'lucide-react'
import { usePrinting } from '@/components/ui/print-sheet'
import { StatGroup } from '@/components/ui/stat-group'
import {
  cleanText,
  coverage,
  declineMetrics,
  formatMonth,
  formatValue,
  operatorLeaders,
  peerSet,
  percentile,
  similarWells,
  timeline,
  wellTitle,
} from '@/lib/bcer/data'
import type { BcerWell, BcerWellDetail } from '@/lib/bcer/types'
import { SeriesChart } from '../charts'
import type { BcerNav } from '../nav'
import { RecordTable } from '../RecordTable'
import { WellTable } from '../WellTable'
import { DAILY_COLOR, GAS_COLOR } from './colors'
import { PaneFacts, chartView, type RecordView } from './recordView'

type PeerWell = BcerWell & { score?: number }

/** A short list of wells: the explorer's own table on screen, its main columns in full on paper. */
function WellList({
  wells,
  nav,
  label,
  fileName,
}: {
  wells: PeerWell[]
  nav: BcerNav
  label: string
  fileName: string
}) {
  if (!usePrinting()) return <WellTable fill wells={wells} label={label} fileName={fileName} nav={nav} />
  return (
    <RecordTable
      rows={wells.map((well) => ({
        wa: well.waNum,
        well: wellTitle(well),
        operator: cleanText(well.operator),
        formation: cleanText(well.formDesc),
        gas_3_yr: well.gasProd3Yr,
        first_production: formatMonth(well.firstProdMon),
      }))}
      label={label}
      labels={{ wa: 'WA', gas_3_yr: '3-yr gas (000 m³)' }}
      empty="No wells."
    />
  )
}

/** What the peers and decline section works out from the whole well index. */
export function peerFigures(well: BcerWellDetail, wells: readonly BcerWell[]) {
  const overview = well.overview
  const area = cleanText(overview.areaDesc)
  const formation = cleanText(overview.formDesc)
  const areaWells = area ? wells.filter((item) => cleanText(item.areaDesc) === area) : []
  const formationWells = formation ? wells.filter((item) => cleanText(item.formDesc) === formation) : []
  const top = (list: BcerWell[]) => [...list].sort((a, b) => b.gasProd3Yr - a.gasProd3Yr).slice(0, 10)
  const peers = peerSet(overview, wells)
  const rank = (own: number, value: (item: BcerWell) => number) => {
    const place = percentile(own, peers.rows.map(value))
    return place === null ? '—' : `P${Math.round(place)}`
  }
  return {
    decline: declineMetrics(well.productionSeries),
    peers,
    rank3: rank(overview.gasProd3Yr, (item) => item.gasProd3Yr),
    rank5: rank(overview.gasProd5Yr, (item) => item.gasProd5Yr),
    similar: similarWells(overview, wells).map(({ well: item, score }) => ({ ...item, score })),
    topArea: top(areaWells),
    topFormation: top(formationWells),
    operators: operatorLeaders(areaWells, 10),
  }
}

export function peerViews(
  well: BcerWellDetail,
  figures: ReturnType<typeof peerFigures>,
  nav: BcerNav,
): Record<string, RecordView> {
  const overview = well.overview
  const { decline, peers } = figures
  const area = cleanText(overview.areaDesc) || 'this area'
  const formation = cleanText(overview.formDesc) || 'this formation'
  const curve = well.productionSeries
    .filter((row) => row.gasVolumeKm3 !== null || row.avgDailyKm3 !== null)
    .map((row) => ({ month: row.periodIndex, gas: row.gasVolumeKm3, daily: row.avgDailyKm3 }))
  const wellList = (label: string, title: string, wells: PeerWell[], file: string): RecordView => ({
    kind: 'table',
    label,
    title,
    content: <WellList wells={wells} label={title} fileName={`well-${overview.waNum}-${file}`} nav={nav} />,
  })

  return {
    curve: chartView(
      {
        label: 'Decline curve',
        title: 'Decline curve',
        aside: '000 m³',
        help: 'Monthly gas and average daily gas in 000 m³, by month from first production.',
      },
      curve.length,
      'No monthly production to fit a decline to.',
      <SeriesChart
        height="fill"
        data={curve}
        xKey="month"
        lines={[
          { key: 'gas', name: 'Monthly gas', color: GAS_COLOR },
          { key: 'daily', name: 'Average daily', color: DAILY_COLOR },
        ]}
        unit="000 m³"
        label="Decline curve"
        xLabel="Month from first production"
        formatX={(value) => `Month ${value}`}
      />,
    ),
    standing: {
      kind: 'facts',
      label: 'Peers and peak',
      title: 'Peer standing and peak',
      content: (
        <PaneFacts>
          <StatGroup
            variant="tiles"
            size="sm"
            columns={2}
            items={[
              {
                label: '3-yr gas percentile',
                value: figures.rank3,
                note: `${formatValue(overview.gasProd3Yr, 0)} 000 m³ vs ${peers.rows.length.toLocaleString('en-CA')} ${peers.label} wells`,
              },
              {
                label: '5-yr gas percentile',
                value: figures.rank5,
                note: `${formatValue(overview.gasProd5Yr, 0)} 000 m³ vs the same peers`,
              },
              {
                label: 'Peak month',
                value: decline.peak ? `Month ${decline.peak.month}` : '—',
                note: decline.peak ? `${formatValue(decline.peak.value, 1)} 000 m³` : undefined,
              },
              {
                label: '12-month decline',
                value: decline.decline12 === null ? '—' : `${formatValue(decline.decline12, 0)} %`,
                note:
                  decline.retention12 === null
                    ? undefined
                    : `${formatValue(decline.retention12, 0)} % of peak at month 12`,
              },
            ]}
          />
        </PaneFacts>
      ),
    },
    cumulative: {
      kind: 'facts',
      label: 'Cumulative',
      title: 'Cumulative gas',
      aside: '000 m³',
      content: (
        <PaneFacts>
          <StatGroup
            variant="tiles"
            size="sm"
            columns={3}
            items={[
              { label: '6-month cumulative', wrapLabel: true, value: formatValue(decline.cum6, 0) },
              { label: '12-month cumulative', wrapLabel: true, value: formatValue(decline.cum12, 0) },
              { label: '24-month cumulative', wrapLabel: true, value: formatValue(decline.cum24, 0) },
              { label: '36-month cumulative', wrapLabel: true, value: formatValue(decline.cum36, 0) },
              { label: 'Month 24 gas', wrapLabel: true, value: formatValue(decline.month24, 1) },
            ]}
          />
        </PaneFacts>
      ),
    },
    similar: wellList('Similar', 'Similar wells', figures.similar, 'similar'),
    topArea: wellList('Top in area', `Top wells in ${area}`, figures.topArea, 'top-area'),
    topFormation: wellList('Top in formation', `Top wells in ${formation}`, figures.topFormation, 'top-formation'),
    operators: {
      kind: 'table',
      label: 'Operators',
      title: `Leading operators in ${area}`,
      help: `The operators with the most gas in ${area} over three years, in 000 m³.`,
      content: (
        <RecordTable
          fill
          rows={figures.operators.map((item) => ({ operator: item.operator, wells: item.count, gas_3_yr: item.gas }))}
          label="Leading operators in the area"
          empty="No operators."
        />
      ),
    },
    timeline: {
      kind: 'table',
      label: 'Timeline',
      title: 'Well timeline',
      content: <RecordTable fill rows={timeline(well)} label="Well timeline" empty="No dated events." />,
    },
    coverage: {
      kind: 'facts',
      label: 'Coverage',
      title: 'Data coverage',
      content: (
        <PaneFacts>
          <ul className="grid grid-cols-2 gap-1.5 text-xs">
            {coverage(well).map((item) => (
              <li key={item.label} className="flex items-center gap-2 rounded-md border px-2 py-1">
                {item.ok ? (
                  <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                ) : (
                  <Circle className="size-4 text-muted-foreground/50" aria-hidden="true" />
                )}
                <span className={item.ok ? '' : 'text-muted-foreground'}>
                  {item.label}
                  <span className="sr-only">{item.ok ? ': reported' : ': none'}</span>
                </span>
              </li>
            ))}
          </ul>
        </PaneFacts>
      ),
    },
  }
}
