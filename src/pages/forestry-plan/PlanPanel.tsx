import { lazy, Suspense, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Droplets, Eye, Layers, Route, TreePine, Trees } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { workspaceAtom } from './state/web'
import { rememberPick, updateCheck, type Workspace } from '../block-planning/store'
import { nearbyHistorySummary } from '../block-planning/nearbyHistory'
import { Projects } from './Projects'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { downloadText } from '@/lib/download'
import {
  checks,
  compareChecks,
  checksText,
  checkIds,
  currentNotes,
  selection,
  resolvePick,
  roadFor,
  roadRevision,
  type Check,
  type PickedBlock,
} from './selection'
import { scenarios, type Scenario } from './scenarios'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { TIMBER_SALES_MAP } from '../forestryLinks'
import type { PlanningEditor } from '../block-planning/interface/commands'

const PlanningReport = lazy(() => import('./report/PlanningReport'))
const icons = {
  'timber-volume': Trees,
  eca: Droplets,
  'road-design': Route,
  'visual-quality': Eye,
  'thlb-impact': TreePine,
}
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
  function check(tool: Check) {
    navigate('/dev/forestry/' + tool, {
      state: {
        forestryRequest: {
          projectId,
          pick,
          tool,
          routeRevision: tool === 'visual-quality' ? roadRevision(roadFor(rows, pick)) : undefined,
        },
      },
    })
  }
  const saved = currentNotes(rows, plan, pick)
  const route = roadFor(saved, pick)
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
              <p className="mt-1 text-sm text-muted-foreground">
                Block impact includes nearby openings. Other tools receive a copy of this boundary after you confirm.
              </p>
              <div className="mt-2 divide-y">
                {(['impact', ...checkIds] as const).map((id) => {
                  const Icon = id === 'impact' ? Layers : icons[id]
                  const [name, purpose] =
                    id === 'impact' ? ['Block impact', 'See which neighbouring openings join the patch.'] : checks[id]
                  const result = saved.find((n) => n.tool === id)
                  return (
                    <div key={id}>
                      <button
                        type="button"
                        aria-label={name}
                        onClick={() => (id === 'impact' ? edit('compare', true) : check(id))}
                        className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                        <span className="flex-1 text-sm font-semibold">
                          {name}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {id === 'visual-quality' && route
                              ? 'Check visibility along ' + route.name + ' from ' + route.project + '.'
                              : purpose}
                          </span>
                        </span>
                        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                      </button>
                      {result && (
                        <div className="mb-2 rounded-md bg-muted/60 p-3 text-sm">
                          <p>{result.summary}</p>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                            <span>Saved in project · {result.date}</span>
                            <ConfirmRemoveButton
                              label={'Remove ' + name + ' result'}
                              question={'Remove this ' + name + ' result?'}
                              detail={
                                result.road
                                  ? 'The copied road line and any visual check tied to it will also be removed. The engineering project stays in Road design.'
                                  : undefined
                              }
                              onConfirm={() => {
                                void updateCheck(project, result, true)
                                  .then(refresh)
                                  .catch(() =>
                                    setFailure('Could not remove this check. Reload the project and try again.'),
                                  )
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {failure && (
                <p role="alert" className="text-destructive">
                  {failure}
                </p>
              )}
            </>
          )}
        </div>
      </div>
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
  return (
    <>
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
            <WorkingBlock key={workspace.project.id} workspace={workspace} refresh={retry} />
            <details className="mt-3 border-t pt-3 text-sm">
              <summary className="cursor-pointer font-medium">Try a different plan</summary>
              <div className="mt-3 max-w-md">
                <Examples />
              </div>
            </details>
          </>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 md:gap-8">
            <div className="space-y-3">
              <h2 className="text-xl font-semibold">Start with a cutblock</h2>
              <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
                Draw a boundary, bring in GeoJSON or choose a timber sale. Set the harvest year, compare patch layouts
                and reuse the same block for volume, access and watershed checks.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    navigate(editor, { state: { projectId: workspace?.project.id, forestryStep: 'blocks' } })
                  }
                >
                  Draw or import blocks <ArrowRight className="size-4" />
                </Button>
                <Button variant="outline" onClick={() => navigate(TIMBER_SALES_MAP)}>
                  Find a timber sale
                </Button>
              </div>
              <button
                type="button"
                className="text-sm font-medium text-primary underline"
                onClick={() => navigate(editor, { state: { projectId: workspace?.project.id } })}
              >
                Open block planning
              </button>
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
