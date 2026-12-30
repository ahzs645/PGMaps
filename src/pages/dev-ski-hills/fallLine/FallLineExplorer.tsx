import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Hill } from '@hart-ski-hill'
import { ArrowLeft, ChevronLeft, ChevronRight, Info, ListFilter, MountainSnow, Snowflake } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { useDismissLayer } from '@/components/ui/dismiss-layer'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { StyledSelect } from '@/components/ui/styled-select'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { RatingBadge } from '../RatingBadge'
import { reportDate, reportedState, runClosed, runPieces, type RunReport } from '../runReport'
import { skiDestinations, type SkiId } from '../skiDestinations'
import { hardestRating, metres, ratingLabel, rise, type SkiItem } from '../skiHill'
import { operators } from '../snowReports'
import {
  analyseRuns,
  percentages,
  prepareRuns,
  pullShares,
  SHAPES,
  surfaceFor,
  type Part,
  type RunAnalysis,
  type Shape,
} from './analysis'
import { FallLineStage } from './FallLineStage'
import { LEFT, LEVEL, RIGHT, SHAPE_NAMES } from './ribbon'

interface Props {
  hillId: SkiId
  hill: Hill
  items: SkiItem[]
  report: RunReport | null
  itemId: string | null
  way: number
  trees: boolean
  onTrees: () => void
  onHill: (id: string) => void
  onSelect: (id: string, way?: number) => void
  onMap: (id?: string) => void
  onRide: (id: string) => void
}

const shapeText: Record<Shape, string> = {
  straight: 'The slope falls mostly along the run.',
  sideways: 'The ground pulls across the run.',
  trough: 'Both edges slope in toward the middle.',
  ridge: 'The ground falls away on both sides.',
}

const profiles: Record<Shape, string> = {
  straight: 'M1 7H25',
  sideways: 'M1 2L25 12',
  trough: 'M1 2Q13 21 25 2',
  ridge: 'M1 12Q13 -7 25 12',
}

function CentrePull({ part }: { part: Part }) {
  const { left, mild, right } = pullShares(part)
  return (
    <div className="space-y-1.5 text-xs tabular-nums">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Pull along the centre</h3>
        <span className="text-muted-foreground">Mild under 4°</span>
      </div>
      <div
        aria-hidden="true"
        className="flex h-2 overflow-hidden rounded-full border border-border"
        style={{ background: LEVEL }}
      >
        <div style={{ width: left + '%', background: LEFT }} />
        <div style={{ width: right + '%', background: RIGHT }} className="ml-auto" />
      </div>
      <div className="flex justify-between">
        <span>{left}% left</span>
        <span>{mild}% mild</span>
        <span>{right}% right</span>
      </div>
    </div>
  )
}

function Shapes({
  run,
  runs,
  select,
  report,
}: {
  run: RunAnalysis
  runs: RunAnalysis[]
  select: (id: string) => void
  report: RunReport | null
}) {
  const [shape, setShape] = useState<Shape | null>(null)
  const shares = percentages(run)
  const ranked = shape ? runs.filter((r) => r.shares[shape] > 0).sort((a, b) => b.shares[shape] - a.shares[shape]) : []
  return (
    <SidebarSection
      title="Run shape"
      subtitle={run.parts.length > 1 ? 'By distance across all sections' : 'By distance along the run'}
    >
      <StatGroup
        variant="tiles"
        size="sm"
        columns={4}
        aria-label="Find runs by shape"
        items={SHAPES.map((key) => ({
          key,
          label: (
            <span className="inline-flex items-center gap-1.5">
              <svg aria-hidden="true" viewBox="0 0 26 14" className="w-5" fill="none">
                <path d={profiles[key]} stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
              {SHAPE_NAMES[key]}
            </span>
          ),
          value: shares[key] + '%',
          tone: run.dominant === key ? 'primary' : 'default',
          onToggle: () => setShape(shape === key ? null : key),
          toggleLabel: 'Rank by ' + SHAPE_NAMES[key],
          pressed: shape === key,
        }))}
      />
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {shapeText[shape ?? run.dominant]} {!shape && 'Choose a shape to rank the runs.'}
      </p>
      {shape && (
        <div className="mt-2">
          <h3 className="py-1 text-xs font-semibold">
            {SHAPE_NAMES[shape]} · {ranked.length} runs
          </h3>
          <div className="max-h-48 overflow-y-auto">
            {ranked.map((r) => (
              <ResultRow
                key={r.item.id}
                title={r.item.title}
                selected={r === run}
                onClick={() => select(r.item.id)}
                leading={<RatingBadge rating={hardestRating(r.item.run)} spoken />}
                subtitle={
                  metres(r.length) +
                  (report && runClosed(r.item.run, report) ? ' · Closed on ' + reportDate(report) : '')
                }
                trailing={<span className="text-xs tabular-nums">{Math.round(100 * r.shares[shape]) || '<1'}%</span>}
              />
            ))}
          </div>
        </div>
      )}
    </SidebarSection>
  )
}

function Method({ hill, spacing, close }: { hill: Hill; spacing: number; close: () => void }) {
  return (
    <DialogShell
      title="How to read a fall line"
      size="md"
      onClose={close}
      bodyClassName="space-y-4 p-5 text-sm leading-relaxed"
    >
      <p>
        At any point, the fall line is the steepest way down. The dotted line follows the mapped run. Look downhill to
        read the colours. Purple falls to your left, orange to your right. The palest parts have little sideways tilt.
        The colour reaches full strength at 25°.
      </p>
      <p>
        Drag to turn the model, use two fingers or the right mouse button to pan, and pinch or scroll to zoom. Select a
        nearby line to change runs. Drag along the strip or use the arrow keys to inspect a point. Its upper edge is
        skier’s left.
      </p>
      <h3 className="font-semibold">Measuring the terrain</h3>
      <p>
        The app samples each mapped section about every 5 m. Pitch measures the slope along the run. A negative pitch
        means the ground rises briefly. Side pull measures the slope across the run. Ground samples here are about{' '}
        {spacing} m apart. The slope uses a span of {Math.max(10, spacing)} m. Smaller features may disappear.
      </p>
      <p>
        A section counts as sideways where the fall line turns at least 20° away from the run, the middle tilts at least
        4° across it and that tilt is at least half the difference between the signed edge tilts. In a trough both edges
        tilt inward at least 5°. On a ridge both tilt outward at least 5°. The rest counts as straight.
      </p>
      <p>
        Edges come from mapped widths or pairs of nearby tree crowns up to 32 m from the line. Dashes show an assumed
        width based on difficulty. Where the band would be too thin to see, the display widens it. Calculations always
        use the original distances.
      </p>
      <h3 className="font-semibold">What the controls show</h3>
      <p>
        Five balls start in each row, about 30 m apart down the selected section, up to 40 rows. Each follows the
        steepest descent for up to 100 m. A coloured trace left the band on that side. A dark one stayed inside. Balls
        have no momentum or steering. Follow run tracks the mapped centre.
      </p>
      <p>
        Snow starts with a metre of cover. Change the depth in the sidebar or Details. Where available, a dated resort
        base reading is another starting depth. It does not measure the snow along this run. The model adds up to 75% in
        hollows and removes up to 75% on crests, then recalculates the angles, colours and paths. Actual snowfall,
        grooming, skier tracks and wind can change the surface.
      </p>
      <p>Use this to explore terrain. Check local signs, closures and avalanche forecasts before skiing.</p>
      <h3 className="font-semibold">Sources</h3>
      <p>
        Inspired by{' '}
        <a
          className="underline"
          href="https://buschbrian.github.io/projects/utah-ski-runs-3d/"
          target="_blank"
          rel="noreferrer"
        >
          Brian Busch’s Utah Ski Runs in 3D
        </a>
        . PGMaps calculates every section from the selected hill’s files in this browser.
      </p>
      <p>{hill.meta.sources?.dem}</p>
      <ul className="list-disc space-y-1 pl-5">
        {hill.meta.attribution?.map((credit) => (
          <li key={credit.id}>
            {credit.url ? (
              <a className="underline" href={credit.url} target="_blank" rel="noreferrer">
                {credit.name}
              </a>
            ) : (
              credit.name
            )}
            {' · '}
            {credit.licence}
          </li>
        ))}
      </ul>
    </DialogShell>
  )
}

export default function FallLineExplorer({
  hillId,
  hill,
  items,
  report,
  itemId,
  way,
  trees,
  onTrees,
  onHill,
  onSelect,
  onMap,
  onRide,
}: Props) {
  const entry = skiDestinations[hillId]
  const spacing = entry.ride.groundSpacingM
  const mobile = useIsMobile()
  const sideControls = useMediaQuery('(max-height: 510px) and (min-width: 480px)')
  const collapsed = mobile || sideControls
  const [details, setDetails] = useState(false)
  const [method, setMethod] = useState(false)
  const [snow, setSnow] = useState(false)
  const [depthChoice, setDepthChoice] = useState('1')
  const operator = operators[hillId]
  const reading = operator?.reports[operator.reports.length - 1]
  const reported = (reading?.baseCm ?? 0) / 100
  const useReading = depthChoice === 'reported' && reported > 0
  const depthM = useReading ? reported : Number(depthChoice) || 1
  const panel = useRef<HTMLDivElement>(null)
  const prepared = useMemo(() => prepareRuns(hill, items), [hill, items])
  const surface = useMemo(() => surfaceFor(hill.terrain, spacing, snow ? depthM : 0), [hill, spacing, snow, depthM])
  const runs = useMemo(() => analyseRuns(surface, prepared), [surface, prepared])
  const run =
    runs.find((r) => r.item.id === itemId) ??
    runs.find((r) => r.length >= 150 && !runClosed(r.item.run, report)) ??
    runs.find((r) => r.length) ??
    runs[0]
  const part = run?.parts.find((p) => p.way === way) ?? run?.parts[0]
  const id = run?.item.id
  // A second tap (Next, Previous, Back or Ride) can arrive before the router commits
  // the first selection. Keep the last intent for event handlers, never for drawing.
  const latest = useRef(id)
  useLayoutEffect(() => {
    latest.current = id
  }, [id])

  // Give a direct link without a run the same selection in the address, in Field and on the map.
  useEffect(() => {
    if (id && (itemId !== id || (way && way !== part?.way))) onSelect(id, part?.way)
  }, [id, part?.way, itemId, way, onSelect])
  const close = () => onMap(latest.current)
  useDismissLayer({ open: !details && !method, layer: panel, outside: false, onDismiss: close })

  if (!run)
    return (
      <InlineAlert tone="info" title="No downhill runs in this package">
        <Button size="sm" onClick={() => onMap()}>
          Back to map
        </Button>
      </InlineAlert>
    )

  const rating = hardestRating(run.item.run)
  const current = runs.indexOf(run)
  const section = run.parts.indexOf(part)
  const choose = (id: string, way?: number) => {
    latest.current = id
    setDetails(false)
    onSelect(id, way)
  }
  const step = (delta: number) => {
    const at = runs.findIndex((r) => r.item.id === latest.current)
    choose(runs[(at + delta + runs.length) % runs.length].item.id)
  }
  const back = (
    <Button size="icon-sm" variant="ghost" title="Back to map" aria-label="Back to map" onClick={close}>
      <ArrowLeft />
    </Button>
  )
  const about = (
    <Button
      size="icon-sm"
      variant="ghost"
      title="How to read a fall line"
      aria-label="How to read a fall line"
      onClick={() => setMethod(true)}
    >
      <Info />
    </Button>
  )
  const picker = (
    <StyledSelect aria-label="Downhill run" value={id} onChange={(e) => choose(e.target.value)}>
      {runs.map(({ item }) => (
        <option key={item.id} value={item.id}>
          {item.title}
        </option>
      ))}
    </StyledSelect>
  )
  const sections = run.parts.length > 1 && (
    <StyledSelect
      aria-label="Run section"
      value={String(part.way)}
      onChange={(e) => choose(id, Number(e.target.value))}
    >
      {run.parts.map((p, i) => (
        <option key={p.way} value={String(p.way)}>
          Section {i + 1} of {run.parts.length} · {metres(p.length)} · {rise(p.samples[0].y)} start
        </option>
      ))}
    </StyledSelect>
  )
  const warning = spacing > 10 && (
    <p className="text-xs font-medium text-warning">{spacing} m terrain · Narrow features may be missing.</p>
  )
  const surfaceText = snow ? 'Simulated snow · ' + depthM + ' m' : 'Bare ground'
  const sidebar = (
    <>
      <SidebarSection>
        <div className="space-y-3">
          <StyledSelect aria-label="Ski hill" value={hillId} onChange={(e) => onHill(e.target.value)}>
            {Object.values(skiDestinations).map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </StyledSelect>
          <div className="flex items-center gap-1">
            <Button size="icon-sm" variant="outline" aria-label="Previous run" onClick={() => step(-1)}>
              <ChevronLeft />
            </Button>
            <div className="min-w-0 flex-1">{picker}</div>
            <Button size="icon-sm" variant="outline" aria-label="Next run" onClick={() => step(1)}>
              <ChevronRight />
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5">
              <RatingBadge rating={rating} /> {ratingLabel(rating)}
            </span>
            <span className="text-muted-foreground">
              {current + 1} of {runs.length} runs
            </span>
          </div>
          {sections}
          {snow && (
            <div className="space-y-1">
              <StyledSelect
                aria-label="Simulated snow depth"
                value={useReading ? 'reported' : String(depthM)}
                onChange={(e) => setDepthChoice(e.target.value)}
              >
                {[0.5, 1, 2, 3].map((value) => (
                  <option key={value} value={value}>
                    Simulated snow · {value} m
                  </option>
                ))}
                {reported > 0 && (
                  <option value="reported">
                    {reported} m base · {reading?.date}
                  </option>
                )}
              </StyledSelect>
              {useReading && (
                <p className="text-xs text-muted-foreground">
                  <a href={operator.reportUrl} target="_blank" rel="noreferrer" className="underline">
                    Base reported {reading?.date}
                  </a>
                  . Depths along the run are simulated.
                </p>
              )}
            </div>
          )}
          {part && (
            <StatGroup
              items={[
                { label: 'Length', value: metres(part.length) },
                { label: 'Drop', value: rise(part.samples[0].y - part.samples[part.samples.length - 1].y) },
                { label: 'Terrain', value: spacing + ' m' },
              ]}
            />
          )}
          {warning}
          {part && <CentrePull part={part} />}
          {report && runPieces(run.item.run, report).some((piece) => piece.state === 'closed') && (
            <p className="text-xs text-muted-foreground">
              <a href={report.source} className="underline" target="_blank" rel="noreferrer">
                Report for {reportDate(report)}
              </a>{' '}
              · {reportedState(run.item.run, report)}
            </p>
          )}
          {run.parts.length < run.item.run.parts.length && (
            <InlineAlert tone="warning" title="Missing terrain">
              Some sections lie outside the available ground model.
            </InlineAlert>
          )}
        </div>
      </SidebarSection>
      {part && <Shapes run={run} runs={runs} select={choose} report={report} />}
      <SidebarSection title="Reading the slope">
        <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <p>
            The fall line is the steepest way down. Purple pulls to the skier’s left, orange to the right. Pale ground
            has little sideways tilt.
          </p>
          <p>
            {surfaceText}. {Math.round(100 * run.estimated)}% of the run edges use assumed widths, marked with dashes.
          </p>
          <p>Check local signs and avalanche conditions before skiing.</p>
          <Button variant="link" size="xs" className="px-0" onClick={() => setMethod(true)}>
            Method and sources
          </Button>
        </div>
      </SidebarSection>
      <SidebarSection>
        <Button variant="outline" className="w-full" size="sm" onClick={() => onRide(latest.current)}>
          <Snowflake aria-hidden="true" /> Ride this run
        </Button>
      </SidebarSection>
    </>
  )

  return (
    <div
      ref={panel}
      className={'flex h-full min-h-0 bg-background text-foreground ' + (collapsed ? 'flex-col' : 'flex-row')}
      data-testid="fall-explorer"
    >
      {collapsed ? (
        <>
          <div className={'shrink-0 space-y-1 border-b border-border px-2 ' + (sideControls ? 'py-1' : 'py-2')}>
            <div className="flex items-center gap-1">
              {back}
              <div className="min-w-0 flex-1">{picker}</div>
              {about}
              <Button size="sm" variant="outline" onClick={() => setDetails(true)}>
                <ListFilter aria-hidden="true" /> Details
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2 px-1 text-2xs text-muted-foreground">
              <span className="truncate">
                {entry.name}
                {sections && ' · ' + (section + 1) + '/' + run.parts.length}
              </span>
              <span className="shrink-0">{surfaceText}</span>
            </div>
            {warning}
          </div>
          {details && (
            <DialogShell title="Fall line" onClose={() => setDetails(false)} bodyClassName="p-0">
              {sidebar}
            </DialogShell>
          )}
        </>
      ) : (
        <MapSidebarShell
          title="Fall line"
          icon={MountainSnow}
          back={back}
          actions={about}
          className="w-80 shrink-0 xl:w-[22rem]"
        >
          {sidebar}
        </MapSidebarShell>
      )}
      {part && (
        <FallLineStage
          hill={hill}
          runs={runs}
          part={part}
          surface={surface}
          trees={trees}
          sideControls={sideControls}
          onTrees={onTrees}
          onSnow={() => setSnow(!snow)}
          onSelect={choose}
        />
      )}
      {method && <Method hill={hill} spacing={spacing} close={() => setMethod(false)} />}
    </div>
  )
}
