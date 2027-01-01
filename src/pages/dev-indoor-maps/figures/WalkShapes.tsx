import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { tickStep } from 'd3'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { SelectField } from '@/components/ui/form-field'
import { LegendList } from '@/components/ui/legend-list'
import { LegendItem } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { median } from '@/lib/median'
import { distanceText } from '@/lib/routeTools/indoorTiming'
import { buildingNames } from '../campusLabels'
import { statsMapUrl } from '../campusStatsLink'
import { statTargets } from '../campusStatsTypes'
import {
  aTarget,
  cautions,
  climbText,
  metresText,
  placeName,
  profileName,
  roomId,
  roomNumber,
  sportNote,
  figureTime,
  walkKind,
} from '../campusStatsView'
import type { FigureProps } from './figureTypes'
import { WalkDiagram } from './WalkDiagram'
import { turnColour, walkExamples, walkFigure } from './walkShapesData'

const turnNote =
  'The model counts changes of direction of at least 30°, skipping short stretches and combining nearby bends.'

export default function WalkShapes({ stats, profile, target, spread, classes }: FigureProps) {
  const [building, setBuilding] = useState('')
  const [view, setView] = useState<'range' | 'pair'>('range')
  const matched = view === 'pair'
  const buildings = useMemo(() => [...new Set(stats.rooms.map((r) => r.building))].sort(), [stats])
  const { examples, count, total, longest, ratio } = useMemo(() => {
    const rows = spread.rooms.filter(({ room }) => !building || room.building === building)
    const middle = building ? median(rows.map((r) => r.metres)) : spread.median
    return {
      examples: walkExamples(stats, rows, target, profile, matched),
      count: rows.length,
      total: stats.rooms.filter((r) => !building || r.building === building).length,
      longest: rows[0]?.metres,
      ratio: middle && rows.length ? rows[0].metres / middle : undefined,
    }
  }, [stats, spread, target, profile, building, matched])
  const width = Math.max(1, ...examples.map(({ frame }) => frame.metresAcross))
  const step = tickStep(0, width, 8)
  const colour = classes.legend[2].colour
  const changesFloor = examples.some(({ walk }) => walk.floors)
  const allNeedLift = examples.length > 1 && examples.every(({ walk }) => walk.needsLift)
  const sport = examples.some(({ room }) => room.building === '14')
  const report = () =>
    walkFigure(
      examples,
      width,
      ['UNBC', 'Walks to ' + aTarget[target], profileName[profile], buildingNames[building]]
        .filter(Boolean)
        .join(' · '),
      [
        matched ? turnNote : 'Each plan is centred on its path. Distances on the axes are offsets from that centre.',
        target === 'exit' && 'Ways out are not emergency routes.',
        sport && sportNote[target],
      ]
        .filter(Boolean)
        .join(' '),
    )
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SelectField
          label="Starting building"
          hideLabel
          value={building}
          onChange={(e) => setBuilding(e.target.value)}
          fieldClassName="w-full min-w-0 sm:w-72"
        >
          <option value="">All buildings</option>
          {buildings.map((id) => (
            <option key={id} value={id}>
              {buildingNames[id] ? id + ' · ' + buildingNames[id] : 'Building ' + id}
            </option>
          ))}
        </SelectField>
        <SegmentedControl
          label="Compare walks"
          size="sm"
          variant="solid"
          value={view}
          onChange={setView}
          className="w-full sm:w-auto"
          options={[
            { value: 'range', label: 'Distance range' },
            { value: 'pair', label: 'Same distance' },
          ]}
        />
        {matched && examples.length > 0 && (
          <p className="min-w-0 flex-1 basis-56 text-sm" aria-live="polite">
            These single-floor walks match to the nearest 0.1 m and differ most in straight-line distance.
          </p>
        )}
        {!matched && count > 0 && (
          <p className="min-w-0 flex-1 basis-56 text-sm" aria-live="polite">
            {building && (
              <>
                {count} of {total} rooms have a {walkKind(profile)}.{' '}
              </>
            )}
            {ratio && ratio > 1.05 ? (
              <>
                The longest walk to {aTarget[target]} is <strong>{ratio.toFixed(1)} times</strong> the median distance.
              </>
            ) : (
              <>
                The longest walk to {aTarget[target]} is {metresText(longest)}.
              </>
            )}
            {allNeedLift && <span className="text-warning"> Each walk shown requires a lift.</span>}
          </p>
        )}
      </div>
      {!examples.length ? (
        <EmptyHint>
          {!count
            ? `No ${walkKind(profile)} to ${aTarget[target]} from these rooms.`
            : matched
              ? 'No pair of single-floor walks here matches to 0.1 m.'
              : 'No route drawings are available.'}
        </EmptyHint>
      ) : (
        <>
          <FigureMenu
            build={report}
            className={`grid grid-cols-2 gap-x-3 gap-y-4 ${matched ? 'mx-auto max-w-xl' : examples.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-4'}`}
          >
            {examples.map(({ label, room, name, walk, turns, straightMetres }) => (
              <div key={roomId(room)} className="min-w-0 space-y-1 text-sm">
                <span className={matched ? 'block font-semibold' : 'block text-xs font-medium text-muted-foreground'}>
                  {label}
                </span>
                <span className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                  <span className="text-lg font-semibold">
                    {matched ? distanceText(walk.metres) : metresText(walk.metres)}
                  </span>
                  <span className="text-xs text-muted-foreground">{figureTime(walk.seconds)}</span>
                </span>
                <span className="block overflow-hidden rounded-md bg-muted/40">
                  <WalkDiagram
                    line={walk.line}
                    colour={colour}
                    metresAcross={width}
                    gridStep={step}
                    links={stats.levelLinks?.(room.storey)}
                    chord={matched}
                    turns={turns}
                  />
                </span>
                <Link
                  to={statsMapUrl({ profile, nearest: target, from: { storey: room.storey, key: room.key } })}
                  className="inline-flex items-center gap-1 rounded py-1 font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-selected-focus touch:min-h-10"
                >
                  <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className={matched ? 'text-xs sm:text-sm' : undefined}>
                    <span className="sr-only">Show walk from </span>
                    {name}
                    {matched && roomNumber(walk.place) && (
                      <span aria-hidden="true" className="whitespace-nowrap">
                        {' '}
                        → {roomNumber(walk.place)}
                      </span>
                    )}
                    <span className="sr-only"> to {placeName(walk.place)} on the map</span>
                  </span>
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {matched && straightMetres !== undefined
                    ? distanceText(straightMetres) + ' straight'
                    : climbText(walk)}
                </span>
                {cautions({ place: walk.place, needsLift: !allNeedLift && walk.needsLift }).map((note) => (
                  <span key={note} className="block text-xs text-warning">
                    {note}
                  </span>
                ))}
                {walk.unconfirmedLift && <span className="block text-xs text-warning">Lift landing unconfirmed</span>}
              </div>
            ))}
          </FigureMenu>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <LegendList order="given" className="flex flex-wrap gap-x-4 gap-y-1 space-y-0">
              <LegendItem label="Start" color="currentColor" />
              <LegendItem
                label={statTargets[target]}
                color="currentColor"
                swatch={<span className="size-2.5 bg-current" />}
              />
              <LegendItem label={matched ? 'Walk' : 'Starting floor'} color={colour} swatchShape="line" />
              {matched && <LegendItem label="Turn" color={turnColour} />}
              {matched && <LegendItem label="Straight line" color="currentColor" swatchShape="dashed-line" />}
              {changesFloor && <LegendItem label="Other floor" color={colour} swatchShape="dashed-line" />}
              {stats.levelLinks && (
                <LegendItem label="Nearby paths" color="hsl(var(--foreground) / 0.22)" swatchShape="line" />
              )}
            </LegendList>
            <span>Each grid square is {step} m wide.</span>
            {matched && <span>{turnNote}</span>}
            {sport && <span>{sportNote[target]}</span>}
          </div>
        </>
      )}
    </>
  )
}
