import { useId, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { FigureMenu } from '@/components/FigureMenu'
import { formatNumber } from '@/lib/format'
import { sectionFigure, frameTicks } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { useRead } from '@/lib/state/web/hooks'
import type { Grid } from './catalogue'
import { surveyRead, noSurvey } from './state/surveys'
import { surveySources, type SurveyPair } from './surveys/pair'
import {
  comparisonPlot,
  olderColour,
  newerColour,
  pairedTransect,
  type SurveyCursor,
  type SurveyLine,
} from './surveyPlot'
import { corridorData } from '../corridorData'

const url = corridorData('tabletop/surveys/milligan.json')

export function useSurveys(grid: Grid | null, key: string) {
  const read = useRead(useMemo(() => (grid ? surveyRead({ grid, url }) : noSurvey), [grid]))
  const pair = read.data
  const transect = useMemo(() => (pair ? pairedTransect(pair, key) : null), [pair, key])
  return { ...read, transect }
}

interface ChartControls {
  cursor: (p: SurveyCursor) => void
  difference: boolean
  setDifference: (on: boolean) => void
}

function SurveyFigure({ line, cursor, difference: delta, setDifference }: ChartControls & { line: SurveyLine }) {
  const instructions = useId()
  const [position, setPosition] = useState<number | null>(null)
  const { stations, layers, low, high } = useMemo(() => comparisonPlot(line, delta), [line, delta])
  const find = (x: number | null) => (x === null ? undefined : stations.find((p) => p.x === x))
  const describe = (x: number | null) => {
    const p = find(x)
    if (!p) return 'Follow the section to read both dates and the difference.'
    const at = formatNumber(Math.round(p.x)) + ' m along'
    if (p.a === null || p.b === null || p.y === null) return at + ' · No shared coverage'
    const rounded = Math.round(p.y * 10) / 10
    return (
      at +
      ' · 2021 ' +
      p.b.toFixed(1) +
      ' m · 2025 ' +
      p.a.toFixed(1) +
      ' m · Δ ' +
      (rounded > 0 ? '+' : '') +
      rounded.toFixed(1) +
      ' m'
    )
  }
  const title = 'Mount Milligan · ' + (delta ? '2025 minus 2021' : '2021 and 2025 elevations')
  const description =
    surveySources.datum +
    '. 12 m grid (column, row) ' +
    line.path.map((p) => '(' + p.join(', ') + ')').join(' to ') +
    '. Gaps lack paired data. Differences cannot establish excavation.'
  return (
    <>
      <div className="tt-survey-legend">
        <strong>
          {line.newer.rise === null && formatNumber(Math.round(line.newer.covered)) + ' of '}
          {formatNumber(Math.round(line.newer.length))} m{line.newer.rise === null && ' supported'}
        </strong>
        {!delta && (
          <span>
            <i style={{ borderColor: olderColour, borderStyle: 'dashed' }} />
            2021
          </span>
        )}
        <span>
          <i style={{ borderColor: newerColour }} />
          {delta ? '2025 − 2021' : '2025'}
        </span>
        <SegmentedControl<'z' | 'd'>
          label="Survey quantity"
          value={delta ? 'd' : 'z'}
          onChange={(s) => setDifference(s === 'd')}
          size="sm"
          fullWidth={false}
          options={[
            { value: 'z', label: 'Height' },
            { value: 'd', label: 'Difference' },
          ]}
        />
      </div>
      <FigureMenu
        build={() => ({
          ...sectionFigure({
            title,
            description,
            xLabel: 'Grid distance (m)',
            unit: delta ? 'Difference (m)' : 'Elevation (m)',
            layers,
            y: [low, high],
            rules: delta ? [{ y: 0, label: 'No change', color: '#64748b', dash: [3, 3] }] : [],
          }),
          source:
            'LidarBC · ' +
            surveySources.older.contract +
            ' and ' +
            surveySources.newer.contract +
            ' · Contains information licensed under the Open Government Licence – British Columbia.',
        })}
      >
        <span id={instructions} className="sr-only">
          Use the left and right arrows to inspect both elevations and the difference. Gaps have no shared coverage.
        </span>
        <CorridorPlot
          label={title}
          describedBy={instructions}
          className="has-[:focus-visible]:bg-white/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-white/60"
          layers={layers}
          x={[0, line.newer.length]}
          y={[low, high]}
          height={131}
          inset={{ top: 10, left: 58, right: 15, bottom: 24 }}
          xAxis={(frame) => ({ ticks: frameTicks(frame, 'x').map((value) => ({ value, label: value + ' m' })) })}
          yAxis={(frame) => ({
            ticks: frameTicks(frame, 'y').map((value) => ({ value, label: value + ' m' })),
            grid: true,
          })}
          stops={stations.map((p) => p.x)}
          describe={describe}
          onCursor={(x) => {
            setPosition(x)
            const p = find(x)
            cursor(p?.y === null ? 'gap' : p?.at)
          }}
        />
      </FigureMenu>
      <p>{describe(position)}</p>
    </>
  )
}

function SurveyNote({ pair }: { pair: SurveyPair }) {
  return (
    <details>
      <summary>Coverage and survey dates · {formatNumber(pair.fullBlocks)} shared 12 m cells</summary>
      <p>
        {formatNumber(pair.nativeCommon)} common 1 m samples. Only complete 12 × 12 m blocks contribute. Turquoise shows
        these blocks on the fixed 2025 display. Grey ground has no comparison. Figures use unraised heights.
      </p>
      {[surveySources.older, surveySources.newer].map(({ range, report, contract }) => (
        <p key={contract}>
          <a href={report} target="_blank" rel="noreferrer">
            {contract}
          </a>{' '}
          · {range}
        </p>
      ))}
      <p>{surveySources.datum}</p>
    </details>
  )
}

export function SurveyPanel({
  survey,
  drawing,
  focus,
  select,
  ...controls
}: ChartControls & {
  survey: ReturnType<typeof useSurveys>
  drawing: boolean
  focus: string
  select: (key: string) => void
}) {
  const pair = survey.data
  const line = survey.transect
  if (!pair)
    return survey.error ? (
      <div className="tt-status" role="alert">
        The paired survey is unavailable. The 2025 model is still visible.
        <Button variant="outline" size="xs" onClick={survey.retry}>
          Retry comparison
        </Button>
      </div>
    ) : (
      <p role="status" className="tt-status">
        Checking both survey grids…
      </p>
    )
  return (
    <section className="tt-profile tt-survey" aria-label="Survey comparison">
      <div className="tt-survey-head">
        <b>Western edge · LidarBC</b>
        <div className="tt-survey-picks">
          <Button
            size="xs"
            touchSize="default"
            variant="ghost"
            aria-pressed={!drawing && !focus}
            onClick={() => select('')}
          >
            Short section
          </Button>
          <Button
            size="xs"
            touchSize="default"
            variant="ghost"
            aria-pressed={!drawing && focus === 'long'}
            onClick={() => select('long')}
          >
            Long section
          </Button>
        </div>
      </div>
      {!drawing &&
        (line ? (
          <SurveyFigure key={focus} line={line} {...controls} />
        ) : (
          <p role="status">This line has no shared profile. Choose another section.</p>
        ))}
      <p>{surveySources.caution}</p>
      <SurveyNote pair={pair} />
    </section>
  )
}
