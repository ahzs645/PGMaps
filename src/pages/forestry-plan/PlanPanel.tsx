import { lazy, Suspense, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { workspaceAtom } from './state/web'
import { rememberPick, updateCheck, type Workspace } from '../block-planning/store'
import { featureCenter } from '@/lib/featureBounds'
import { sendBlocks, type PlanBlocksForEditor } from '../dev-cutblock/transfer'
import { Arriving } from './Arriving'
import { Checks } from './Checks'
import { parseDesign } from './design'
import type { LawSection } from './law'
import { Overview } from './Overview'
import { Roads } from './Roads'
import { Start } from './Start'
import { nearbyHistorySummary } from '../block-planning/nearbyHistory'
import { Projects } from './Projects'
import { downloadText } from '@/lib/download'
import {
  checkRequest,
  compareChecks,
  checksText,
  currentNotes,
  projectRoads,
  selection,
  resolvePick,
  type Check,
  type PickedBlock,
} from './selection'
import { scenarios, type Scenario } from './scenarios'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { PlanningEditor } from '../block-planning/interface/commands'

const PlanningReport = lazy(() => import('./report/PlanningReport'))
const Law = lazy(() => import('./Law'))
const ha = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ha'
const editor = FORESTRY_PLANNERS.blocks.href

function Examples() {
  const [which, setWhich] = useState<Scenario>('princeGeorge')
  const navigate = useNavigate()
  return (
    <div className="space-y-3">
      <SelectField label="Practice with a synthetic plan" value={which} onValueChange={(v) => setWhich(v as Scenario)}>
        {Object.entries(scenarios).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <p className="text-sm text-muted-foreground">
        {which === 'princeGeorge'
          ? 'Compare cutting now with a ten-year delay beside two older openings.'
          : 'Compare a smaller cut and a ten-year delay in the same watershed.'}
      </p>
      <Button variant="outline" onClick={() => navigate(editor, { state: { practice: which } })}>
        Open example plan
      </Button>
    </div>
  )
}

/** Same footprint as the assessment, with cut-outs and separate parts retained. */
function outlineOf(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  const parts = polygons.map((poly) =>
    poly
      .map(
        (ring) =>
          'M' +
          ring
            .map(([lng, lat]) => {
              const [x, north] = lngLatToAlbers(lng, lat)
              const y = -north
              left = Math.min(left, x)
              top = Math.min(top, y)
              right = Math.max(right, x)
              bottom = Math.max(bottom, y)
              return x + ',' + y
            })
            .join('L') +
          'Z',
      )
      .join(''),
  )
  const pad = Math.max(1, right - left, bottom - top) * 0.08
  return { parts, viewBox: [left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad].join(' ') }
}
function Footprint({ geometry }: { geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon }) {
  const outline = useMemo(() => outlineOf(geometry), [geometry])
  return (
    <svg
      className="size-16 shrink-0 text-primary"
      viewBox={outline.viewBox}
      role="img"
      aria-label="Selected footprint in BC Albers"
    >
      {outline.parts.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="currentColor"
          fillOpacity=".16"
          fillRule="evenodd"
          stroke="currentColor"
          vectorEffect="non-scaling-stroke"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  )
}

function WorkingBlock({ workspace, refresh }: { workspace: Workspace; refresh: () => void }) {
  const { project, plan, rows } = workspace
  const projectId = project.id
  const navigate = useNavigate()
  const { state } = useLocation()
  const [requested, setRequested] = useState<PickedBlock | undefined>(() =>
    state?.projectId === projectId ? state.pick : project.pick,
  )
  const [failure, setFailure] = useState('')
  const picked = resolvePick(plan, requested)
  const current = picked ?? selection(plan, plan.blocks[0].id, plan.reviewSchedule)!
  const { pick, block, schedule, active, shape, hectares, year } = current
  const choose = (blockId: string, scheduleId: string) => {
    const next = selection(plan, blockId, scheduleId)!
    setRequested(next.pick)
    navigate('.', { replace: true, state: { projectId, pick: next.pick } })
    void rememberPick(project, next.pick).catch(() => setFailure('The selection could not be saved.'))
  }
  function edit(step: PlanningEditor, impact = false) {
    navigate(editor, { state: { projectId, pick, forestryStep: step, impact } })
  }
  function check(tool: Check | 'impact') {
    if (tool === 'impact') return edit('compare', true)
    navigate('/dev/forestry/' + tool, { state: { forestryRequest: checkRequest(projectId, rows, pick, tool) } })
  }
  function law(section: LawSection) {
    navigate(editor, { state: { projectId, pick, forestryStep: 'review', reviewSection: section } })
  }
  /** Every block as it stands in this schedule, for the tools that take a set of boundaries. */
  const boundaries = plan.blocks.map((b) => {
    const { shape: s } = selection(plan, b.id, schedule.id)!
    return { id: b.id, name: b.name, source: b.source || plan.area.source, geometry: s.geometry }
  })
  function reshape() {
    const planBlocks: PlanBlocksForEditor = {
      project: projectId,
      active: block.id,
      blocks: boundaries,
      roads: projectRoads(workspace.roads, rows),
    }
    navigate('/dev/forestry/cutblock-editor', { state: { planBlocks } })
  }
  function volumes() {
    const features = boundaries.map((b) => ({
      type: 'Feature',
      properties: { name: b.name },
      geometry: b.geometry,
    }))
    sendBlocks('/dev/forestry/avast-volume', JSON.stringify({ type: 'FeatureCollection', features }), navigate)
  }
  const centre = featureCenter({ geometry: shape.geometry })
  const saved = currentNotes(rows, plan, pick)
  const history = nearbyHistorySummary(plan)
  const [comparing, setComparing] = useState(false)
  const comparison = rows.some((note) => note.pick.blockId === block.id) ? compareChecks(plan, block.id, rows) : []
  const review = plan.schedules.find((s) => s.id === plan.reviewSchedule)!
  return (
    <>
      {requested && !picked && (
        <p className="mb-3 text-sm text-warning" role="status">
          Your last selection changed. Check the block and schedule below.
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Current plan</h2>
            <span className="text-xs text-muted-foreground">
              {plan.blocks.length} {plan.blocks.length === 1 ? 'block' : 'blocks'} · {plan.baseline.length} past
              disturbances
            </span>
          </div>
          <SelectField label="Working block" value={block.id} onValueChange={(v) => choose(v, schedule.id)}>
            {plan.blocks.map((b) => (
              <option value={b.id} key={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Harvest schedule" value={schedule.id} onValueChange={(v) => choose(block.id, v)}>
            {plan.schedules.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <div className="flex items-center gap-3 rounded-md bg-muted/60 p-3 text-sm">
            <Footprint geometry={shape.geometry} />
            <div className="min-w-0">
              <p className="font-medium">
                {year === null ? 'No effective harvest' : 'Harvest in ' + year} · {ha(hectares)} gross
              </p>
              <p className="mt-1 text-muted-foreground">
                {shape.name} · {block.source || plan.area.source}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => edit('blocks')}>Edit blocks</Button>
            <Button variant="outline" onClick={() => edit('schedules')}>
              Edit schedules
            </Button>
            <Button variant="outline" onClick={() => edit('compare')}>
              Compare patches
            </Button>
            <Button variant="outline" onClick={reshape}>
              Reshape or split
            </Button>
          </div>
          {history && <p className="text-xs text-muted-foreground">{history}</p>}
          {(!plan.area.district || !plan.area.ndu || !plan.baseline.length) && (
            <p className="text-sm text-muted-foreground">
              {!plan.baseline.length && 'Add past disturbances to include neighbouring openings. '}
              {(!plan.area.district || !plan.area.ndu) &&
                'The Prince George patch trend needs a reporting unit. Use Block impact for a footprint comparison.'}
            </p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-primary">
            {active && !plan.area.unit && (
              <button type="button" className="underline" onClick={() => edit('area')}>
                Find nearby disturbances
              </button>
            )}
            <button type="button" className="underline" onClick={() => edit('area')}>
              Area &amp; baseline
            </button>
            <button type="button" className="underline" onClick={() => edit('review')}>
              Review · {review.name}
            </button>
          </div>
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Check this block</h2>
          {!active ? (
            <p className="mt-3 text-sm" role="status">
              {year === null
                ? 'Choose a schedule with an effective cut or edit its timing to assess this block.'
                : 'The selected footprint has no measurable area. Edit the block first.'}
            </p>
          ) : (
            <>
              <Checks
                saved={saved}
                pick={pick}
                open={check}
                remove={(note) =>
                  void updateCheck(project, note, true)
                    .then(refresh)
                    .catch(() => setFailure('Could not remove this check. Reload the project and try again.'))
                }
              />
              {failure && (
                <p role="alert" className="text-destructive">
                  {failure}
                </p>
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-5 grid gap-5 border-t pt-4 md:grid-cols-2 md:gap-8">
        <Suspense
          fallback={
            <p role="status" className="text-sm">
              Reading the legal review…
            </p>
          }
        >
          <Law plan={plan} blockId={block.id} scheduleId={schedule.id} open={law} />
        </Suspense>
        <div className="min-w-0 space-y-5">
          <Roads
            workspace={workspace}
            chosen={current}
            draw={() => edit('blocks')}
            refresh={(next) => {
              if (next) setRequested(next)
              refresh()
            }}
          />
          <section aria-label="Look around this block">
            <h2 className="text-lg font-semibold">Look around this block</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              These open at the block. What you find there stays in the tool.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {centre &&
                [
                  { name: 'Fish habitat', to: `fish-habitat?at=${centre[0].toFixed(5)},${centre[1].toFixed(5)}` },
                  { name: 'Historic air photos', to: `airphotos?at=${centre[0].toFixed(5)},${centre[1].toFixed(5)}` },
                  {
                    name: 'Species suitability',
                    to: `cciss-suitability?pointLng=${centre[0].toFixed(5)}&pointLat=${centre[1].toFixed(5)}`,
                  },
                ].map(({ name, to }) => (
                  <Button key={name} size="sm" variant="outline" onClick={() => navigate('/dev/forestry/' + to)}>
                    {name}
                  </Button>
                ))}
              <Button size="sm" variant="outline" onClick={volumes}>
                AVAST volume, {plan.blocks.length === 1 ? 'this block' : 'all blocks'}
              </Button>
            </div>
          </section>
        </div>
      </div>
      {plan.blocks.length > 1 && (
        <Overview
          plan={plan}
          rows={rows}
          scheduleId={schedule.id}
          blockId={block.id}
          choose={(id) => choose(id, schedule.id)}
        />
      )}
      {comparison.some((row) => row.observations.length > 0) && (
        <section aria-label="Saved checks" className="mt-4 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="outline" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
              {comparing ? 'Hide comparison' : 'Compare saved checks'}
            </Button>
            <button
              type="button"
              className="text-sm font-medium text-primary underline"
              onClick={() =>
                downloadText(
                  checksText(block.name, block.source || plan.area.source, comparison),
                  block.name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80) + '-checks.txt',
                )
              }
            >
              Download checks for this block
            </button>
          </div>
          {comparing && (
            <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
              {comparison.map((row) => (
                <div key={row.id} className="space-y-1 rounded-md bg-muted/60 p-3">
                  <h3 className="font-semibold">{row.name}</h3>
                  <p className="text-muted-foreground">{row.scope}</p>
                  {row.observations.length ? (
                    row.observations.map((text, i) => <p key={i}>{text}</p>)
                  ) : (
                    <p>No saved checks</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  )
}

function CurrentPlan() {
  const { data: workspace, loading, error, retry } = useRead(workspaceAtom)
  const [report, setReport] = useState(false)
  const plan = workspace?.plan
  const navigate = useNavigate()
  const { state } = useLocation()
  const design = useMemo(() => parseDesign(state?.arrivingDesign), [state?.arrivingDesign])
  // The router clears the entry in its own time; the card goes with the click.
  const [handled, setHandled] = useState<typeof design>(null)
  const settle = () => {
    setHandled(design)
    navigate('.', { replace: true, state: null })
  }
  // Work that arrives chooses its block: reopen the working block on that choice once it is read back.
  const [arrived, setArrived] = useState(Infinity)
  return (
    <>
      {design && design !== handled && workspace && !loading && !workspace.unreadable && (
        <Arriving
          key={workspace.project.id}
          design={design}
          workspace={workspace}
          close={settle}
          done={({ revision }) => {
            settle()
            setArrived(revision)
            retry()
          }}
        />
      )}
      {!loading && !error && workspace && (
        <Projects
          key={workspace.project.id + '-' + workspace.project.revision}
          workspace={workspace}
          refresh={retry}
          report={() => setReport(true)}
        />
      )}
      {report && workspace && (
        <Suspense fallback={<p role="status">Opening report…</p>}>
          <PlanningReport
            plan={workspace.plan}
            rows={workspace.rows}
            projectName={workspace.project.name}
            onClose={() => setReport(false)}
          />
        </Suspense>
      )}
      <section
        aria-label="Block plan"
        className="mb-8 rounded-xl border bg-card p-4 text-card-foreground shadow-sm [overflow-wrap:anywhere] sm:p-6"
      >
        {loading ? (
          <p role="status">Opening the plan in this browser…</p>
        ) : error ? (
          <p role="alert">
            Could not read the saved plan.{' '}
            <Button variant="outline" onClick={retry}>
              Retry
            </Button>
          </p>
        ) : workspace?.unreadable ? (
          <div role="alert" className="space-y-3 text-sm">
            <p>
              Could not open {workspace.project.name}. {workspace.unreadable.message} Download the original data for
              recovery, then select another project or create a new one above.
            </p>
            <Button
              variant="outline"
              onClick={() =>
                downloadText(
                  JSON.stringify({ project: workspace.project, plan: workspace.unreadable?.raw, rows: workspace.rows }),
                  'forestry-recovery.json',
                  'application/json',
                )
              }
            >
              Download recovery data
            </Button>
          </div>
        ) : workspace && plan?.blocks.length ? (
          <>
            <WorkingBlock
              key={workspace.project.id + (workspace.project.revision >= arrived ? arrived : '')}
              workspace={workspace}
              refresh={retry}
            />
            <details className="mt-3 border-t pt-3 text-sm">
              <summary className="cursor-pointer font-medium">Try a different plan</summary>
              <div className="mt-3 max-w-md">
                <Examples />
              </div>
            </details>
          </>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 md:gap-8">
            <div className="min-w-0 space-y-5">
              {workspace && (
                <Roads
                  workspace={workspace}
                  chosen={null}
                  refresh={retry}
                  draw={() => navigate(editor, { state: { projectId: workspace.project.id, forestryStep: 'blocks' } })}
                />
              )}
              <Start projectId={workspace?.project.id} />
            </div>
            <div className="min-w-0 md:border-l md:pl-8">
              <Examples />
            </div>
          </div>
        )}
      </section>
    </>
  )
}
export default function PlanPanel() {
  return (
    <ToolState>
      <CurrentPlan />
    </ToolState>
  )
}
