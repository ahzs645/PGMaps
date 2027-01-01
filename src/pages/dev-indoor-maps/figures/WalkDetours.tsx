import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { ScatterPlot, type XYDomain } from '@pgmaps/geo-toolkit/visualizations/react'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { SelectField } from '@/components/ui/form-field'
import { EmptyHint } from '@/components/ui/result-list'
import { scatter } from '@/lib/plotExport'
import { distanceText } from '@/lib/routeTools/indoorTiming'
import { statsMapUrl } from '../campusStatsLink'
import { aTarget, placeName, profileName, roomId, roomNumber } from '../campusStatsView'
import { storeyName } from '../mapFloors'
import { printInk } from './figureColours'
import type { FigureProps } from './figureTypes'
import { WalkDiagram } from './WalkDiagram'
import { walkDetours, type Detour } from './walkDetoursData'

const straight = 'Straight-line distance (m)'
const walking = 'Walking distance (m)'
const selectedColour = '#cd580b'
const ends = ({ room, nearest }: Detour) =>
  (roomNumber(room) ?? placeName(room)) + ' → ' + (roomNumber(nearest) ?? placeName(nearest))

/** Use GraphKit's own point hit, including keyboard inspection and zoom, for selection. */
function Reading({ point, activeRef }: { point: Detour; activeRef: RefObject<Detour | null> }) {
  useLayoutEffect(() => {
    activeRef.current = point
    return () => {
      activeRef.current = null
    }
  }, [point, activeRef])
  return (
    <>
      <div className="font-medium">{ends(point)}</div>
      <div>
        {distanceText(point.y)} walk · {distanceText(point.x)} straight
      </div>
    </>
  )
}

export default function WalkDetours({ stats, profile, target, spread, classes }: FigureProps) {
  const { points, twice, limit } = useMemo(() => walkDetours(spread.rooms), [spread.rooms])
  const [choice, choose] = useState<Detour>()
  const [focus, setFocus] = useState<'zoom' | 'points'>()
  const [view, setView] = useState<{ points: Detour[]; domain: XYDomain }>()
  const zoom = view?.points === points ? view.domain : null
  const activeRef = useRef<Detour | null>(null)
  const down = useRef<{ x: number; y: number; hit: Detour | null } | null>(null)
  // The first point has the biggest difference. A new target or profile starts there again.
  const shown = choice && points.includes(choice) ? choice : points[0]
  const options = useMemo(() => points.map((p) => ({ value: roomId(p.room), label: ends(p) })), [points])
  const series = useMemo(
    () =>
      shown
        ? [
            { name: 'Other rooms', color: classes.legend[3].colour, points: points.filter((p) => p !== shown) },
            { name: ends(shown), color: selectedColour, points: [shown] },
          ]
        : [],
    [points, shown, classes],
  )
  const walk = useMemo(
    () => shown && stats.nearest(shown.room, target, profile, 1)?.[0],
    [stats, shown, target, profile],
  )
  if (!shown) return <EmptyHint>No walk to {aTarget[target]} stays on one floor.</EmptyHint>
  const title = `Same-floor walks to ${aTarget[target]} · ${profileName[profile]}`
  const comparison = `same-floor walks to ${aTarget[target]} cover at least twice the straight-line distance on the plan.`
  const { room, nearest, x, y } = shown
  return (
    <>
      <p className="text-sm">
        <strong>
          {twice} of {points.length}
        </strong>{' '}
        {comparison}
      </p>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_18rem]">
        <FigureMenu
          build={() => {
            const paper = [{ ...series[0], color: printInk }, series[1]]
            const figure = scatter(title, straight, walking, paper, `${twice} of ${points.length} ${comparison}`)
            return {
              ...figure,
              options: { ...figure.options, xMin: 0, xMax: limit, yMin: 0, yMax: limit },
              publication: { referenceLines: [{ slope: 1, dash: '4 4', label: 'Equal distances' }] },
            }
          }}
        >
          <ChartAxisTitles x={straight} y={walking}>
            <div
              onFocus={(e) => {
                // The outer group controls zoom. Its child steps through individual points.
                if (e.target.matches('[role=group]:focus-visible')) {
                  setFocus(e.target.querySelector('[role=group]') ? 'zoom' : 'points')
                }
              }}
              onBlur={() => setFocus(undefined)}
              className="outline-none"
              onPointerDownCapture={(e) => {
                // Mouse down clears the readout for dragging. Touch sets it on that press.
                down.current =
                  e.button === 0
                    ? { x: e.clientX, y: e.clientY, hit: e.pointerType === 'touch' ? null : activeRef.current }
                    : null
              }}
              onClick={(e) => {
                const press = down.current
                if (
                  !press ||
                  Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6 ||
                  (e.target as Element).closest('button')
                )
                  return
                const point = press.hit ?? activeRef.current
                if (point) choose(point)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && activeRef.current) choose(activeRef.current)
              }}
            >
              <ScatterPlot
                key={target + profile}
                label={title}
                series={series}
                extent={[0, limit, 0, limit]}
                zoom={zoom}
                onZoom={(domain) => setView(domain ? { points, domain } : undefined)}
                height={272}
                identityLine
                opacity={0.86}
                radius={3}
                renderTooltip={(point) => <Reading point={point} activeRef={activeRef} />}
              />
            </div>
          </ChartAxisTitles>
          <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
            {focus === 'zoom' ? (
              <strong className="text-foreground">Use + or − to zoom. Tab moves to the dots.</strong>
            ) : focus === 'points' ? (
              <strong className="text-foreground">
                Use the left and right arrows to inspect dots. Press Enter to pick a walk.
              </strong>
            ) : (
              'Pick a dot to see the walk.'
            )}{' '}
            The dashed diagonal marks equal distances.
          </p>
        </FigureMenu>
        <div className="min-w-0 space-y-2">
          <SelectField
            label="Walks by extra distance"
            value={roomId(room)}
            onValueChange={(id) => {
              const p = points.find((point) => roomId(point.room) === id)
              if (!p) return
              choose(p)
              if (zoom && (p.x < zoom[0] || p.x > zoom[1] || p.y < zoom[2] || p.y > zoom[3])) setView(undefined)
            }}
            options={options}
            searchPlaceholder="Find a room"
          >
            {null}
          </SelectField>
          <div className="space-y-1 text-sm" aria-live="polite">
            <div className="flex flex-wrap gap-x-4 font-semibold tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2" style={{ borderColor: selectedColour }} />
                {distanceText(y)} walk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-muted-foreground" />
                {distanceText(x)} straight
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              {storeyName(room.storey)} · {y - x < 0.1 ? 'Under 0.1 m' : distanceText(y - x)} extra
            </div>
          </div>
          {walk && walk.metres === y && walk.place.key === nearest.key && walk.line.length === 1 && (
            <div
              className="mx-auto max-w-60 overflow-hidden rounded-md bg-muted/40"
              role="img"
              aria-label={`Walk from ${placeName(room)} to ${placeName(nearest)} with the straight line dashed`}
            >
              <WalkDiagram line={walk.line} colour={selectedColour} links={stats.levelLinks?.(room.storey)} chord />
            </div>
          )}
          <Button asChild size="sm" variant="outline" className="w-full">
            <Link to={statsMapUrl({ profile, nearest: target, from: { storey: room.storey, key: room.key } })}>
              <MapPin /> Show this walk on the map
            </Link>
          </Button>
        </div>
      </div>
    </>
  )
}
