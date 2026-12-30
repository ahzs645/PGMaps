import { useEffect, useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, LocateFixed, Pause, Play, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { formatNumber } from '@/lib/format'
import { FigureMenu } from '@/components/FigureMenu'
import { sectionFigure, SECTION_TIP, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { ChangeView } from './CityLayers'
import { colourYear, inventoryYears, networkOf, mappedNetworks, NETWORKS, YEAR_KEY, type View } from './cityModel'
import { COMPLETION_COLOUR } from './state/permitSites'
import type { CityData, Utility } from './sceneData'

export type YearSubject = 'mains' | 'permits' | 'parcels'

// GraphKit reports use white paper. Keep the network hues with darker inks than the night map.
const mainInk: Record<Utility, string> = {
  water: '#00748d',
  transmission: '#294bb8',
  otherWater: '#4a6578',
  storm: '#a44905',
  sanitary: '#147046',
}

const options = [
  { value: 'mains', label: 'Mains', title: 'Installation years for current mains' },
  { value: 'permits', label: 'New permits', title: 'Completed new-building permits at matched addresses' },
  { value: 'parcels', label: 'Parcel years', title: 'Parcel improvement years for current outlines' },
] as const
const notes = {
  mains: {
    heading: 'Main sections',
    title: 'Current main sections by installation year',
    unit: 'Sections',
    axis: 'Installation year',
    slider: 'Mains installed through year',
    close: 'Close installation years',
    description: 'Annual counts include all networks, even when hidden on the map. Undated sections are omitted.',
  },
  permits: {
    heading: 'Completions',
    title: 'New-building permits by completion year',
    unit: 'Permits',
    axis: 'Completion year',
    slider: 'Permits completed through year',
    close: 'Close completion years',
    description:
      'Annual NEW permit completions at matched addresses. One address can have several files. Completion dates cannot establish building age.',
  },
  parcels: {
    heading: 'Parcel years',
    title: 'Current footprints by parcel improvement year',
    unit: 'Footprints',
    axis: 'Parcel year',
    slider: 'Buildings through year',
    close: 'Close parcel years',
    description:
      'BC Assessment improvement years for current outlines. Buildings can share a parcel. Undated outlines are omitted.',
  },
}

export function subjectFor(view: View): YearSubject {
  return view.installed !== null ? 'mains' : view.completed !== null ? 'permits' : 'parcels'
}
function dates(view: View, year: number, end: number): View {
  if (view.completed !== null) return { ...view, completed: year }
  return view.installed !== null
    ? { ...view, installed: year }
    : { ...view, colourYears: true, through: year === end ? null : year }
}

export function AgeDock({
  data,
  view,
  change,
  switchInventory,
  hasYears,
  showAddress,
  close,
}: {
  data: CityData
  view: View
  change: ChangeView
  switchInventory: (subject: YearSubject) => void
  hasYears: boolean
  showAddress?: () => void
  close: () => void
}) {
  const [playing, play] = useState(false)
  const instructions = useId()
  const short = useMediaQuery('(max-height: 640px)')
  const [expand, setExpand] = useState<boolean | null>(null)
  const expanded = expand ?? !short
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
  const subject = subjectFor(view)
  const { heading, title, description, axis, slider, close: closeLabel, unit } = notes[subject]
  const available = options.filter(
    (o) => o.value === 'mains' || (o.value === 'parcels' ? hasYears : !!data.completions),
  )
  const mains = subject === 'mains'
  const completed = subject === 'permits'
  const rows = mains ? data.mains : completed ? data.completions?.records : data.buildings
  const years = useMemo(() => inventoryYears(rows ?? []), [rows])
  const annual = useMemo(
    () =>
      mains
        ? mappedNetworks(data.mains).map((kind) => {
            const sections = data.mains.filter((m) => networkOf(m) === kind)
            const counts = new Map(inventoryYears(sections).map(({ x, y }) => [x, y]))
            const undated = sections.filter((m) => m.year === null).length
            return { kind, undated, points: years.map(({ x }) => ({ x, y: counts.get(x) ?? 0 })) }
          })
        : [],
    [data.mains, mains, years],
  )
  const layers = useMemo<Layer[]>(() => {
    if (completed)
      return [{ kind: 'stems', name: 'Permits', color: COMPLETION_COLOUR, print: '#a8396b', size: 6, points: years }]
    if (mains)
      return annual.map(({ kind, points }) => ({
        kind: 'line' as const,
        points,
        color: NETWORKS[kind].colour,
        print: mainInk[kind],
        ...(kind === 'water' ? { dash: [5, 3] } : {}),
        name: NETWORKS[kind].label,
        size: 1.6,
      }))
    return YEAR_KEY.filter((k) => k.through !== null)
      .map((k) => ({
        kind: 'stems' as const,
        color: k.colour,
        name: k.label,
        size: 2,
        points: years.filter((p) => colourYear(p.x) === k.colour),
      }))
      .filter((l) => l.points.length > 0)
  }, [annual, mains, completed, years])
  const start = years[0]?.x,
    end = years[years.length - 1]?.x,
    selected = view.installed ?? view.completed ?? view.through ?? end
  const total = years.at(-1)?.through ?? 0
  const undated = mains
    ? annual.reduce((n, row) => n + (view.shown[row.kind] ? row.undated : 0), 0)
    : (rows?.length ?? 0) - total
  const count = years[selected - start]?.through ?? 0
  const rules = [{ x: selected, color: '#fff', print: '#20374b', size: 1.5 }]
  const quantity = (value: number) => formatNumber(value) + ' ' + (value === 1 ? unit.slice(0, -1) : unit).toLowerCase()
  const through = (n: number) => 'Through ' + n + ' · ' + quantity(years[n - start]?.through ?? 0)
  const asOf = completed && data.completions ? data.completions.asOf : data.asOf

  const max = mains
    ? Math.max(...annual.flatMap(({ points }) => points.map((p) => p.y)))
    : Math.max(...years.map((p) => p.y))
  const describe = (n: number) =>
    mains
      ? n +
        ' · ' +
        annual.map(({ kind, points }) => formatNumber(points[n - start].y) + ' ' + NETWORKS[kind].key).join(' · ')
      : n + ' · ' + quantity(years[n - start].y)
  const pickYear = (year: number) => {
    play(false)
    set(year)
  }
  const set = (n: number) => change((v) => dates(v, n, end))
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(
      () => {
        const n = reduce ? end : Math.min(selected + 1, end)
        if (n === end) play(false)
        change((v) => dates(v, n, end))
      },
      completed ? 540 : 115,
    )
    return () => window.clearTimeout(timer)
  }, [change, selected, end, playing, reduce, completed])
  const toggle = () => {
    if (playing) play(false)
    else if (reduce) set(end)
    else {
      if (selected >= end) set(start)
      play(true)
    }
  }
  return (
    <div className="city-age">
      <div className="city-miniheading">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse timeline chart' : 'Expand timeline chart'}
          onClick={() => setExpand(!expanded)}
        >
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </Button>
        <h2>{heading}</h2>
        <span>
          {formatNumber(count)} of {formatNumber(total)} {completed ? 'files' : 'dated'}
        </span>
        <Button variant="ghost" size="icon-xs" aria-label={closeLabel} onClick={close}>
          <X size={15} />
        </Button>
      </div>
      {available.length > 1 && (
        <SegmentedControl
          value={subject}
          label="Timeline"
          options={available}
          onChange={(next) => {
            if (next !== subject) switchInventory(next)
          }}
          size="sm"
          variant="solid"
        />
      )}
      {mains && expanded && (
        <div className="city-year-legend">
          {annual.map(({ kind: key }) => (
            <span key={key} className={'is-' + key} style={{ color: cssPictureColour(NETWORKS[key].colour) }}>
              {NETWORKS[key].key}
            </span>
          ))}
        </div>
      )}
      {years.length > 1 && (
        <>
          {expanded && (
            <FigureMenu
              build={() => ({
                ...sectionFigure({
                  title: 'Downtown Prince George · ' + title,
                  unit,
                  xLabel: axis,
                  layers,
                  rules: [{ ...rules[0], label: through(selected) }],
                  description,
                }),
                source:
                  asOf + ' · Contains information licensed under the Open Government License – City of Prince George.',
              })}
            >
              <span id={instructions} className="sr-only">
                Use the left and right arrows to inspect annual counts. Press Enter or Space to set the cutoff year.
              </span>
              <CorridorPlot
                label={title}
                describedBy={instructions}
                layers={layers}
                rules={rules}
                height={85}
                inset={{ left: 14, right: 17, top: 5, bottom: 20 }}
                x={[start - 0.5, end + 0.5]}
                y={[0, max * 1.07]}
                xAxis={{
                  ticks: years
                    .filter((p) => p.x % (completed ? 5 : 25) === 0)
                    .map((p) => ({ value: p.x, label: String(p.x) })),
                }}
                yAxis={{ ticks: [] }}
                stops={years.map((p) => p.x)}
                describe={(x) => (x === null ? through(selected) : describe(x))}
                tip={describe}
                tipClassName={SECTION_TIP}
                onSelect={pickYear}
              />
            </FigureMenu>
          )}
          <div className="city-year-controls">
            <Button
              size="icon-xs"
              touchSize="sm"
              variant="secondary"
              onClick={toggle}
              aria-label={playing ? 'Pause years' : reduce ? 'Show latest year' : 'Play years'}
            >
              {playing ? <Pause size={13} /> : <Play size={13} />}
            </Button>
            <span>{start}</span>
            <Slider
              aria-label={slider}
              min={start}
              max={end}
              step={1}
              value={[selected]}
              formatValue={through}
              onValueChange={([n]) => pickYear(n)}
            />
            <strong>{selected}</strong>
          </div>
        </>
      )}
      <div className="city-year-note">
        {expanded && (
          <p>
            {completed ? (
              view.shown.completions ? (
                'Pink stems count completed new-building permits. Dates refer to the files.'
              ) : (
                'Completion markers hidden. Turn them on in Layers.'
              )
            ) : mains ? (
              view.mode === 'surface' || !annual.some(({ kind }) => view.shown[kind]) ? (
                'Mains hidden on map. Chart counts all networks.'
              ) : (
                <>
                  Chart counts all networks ·{' '}
                  {undated ? formatNumber(undated) + ' undated in grey' : 'Visible mains all dated'}.
                </>
              )
            ) : (
              <>{formatNumber(undated)} undated outlines stay grey. Current footprints only.</>
            )}
          </p>
        )}
        {showAddress && (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              play(false)
              showAddress()
            }}
            title="Visit each matched address in turn"
          >
            <LocateFixed size={13} /> Show address
          </Button>
        )}
      </div>
    </div>
  )
}
