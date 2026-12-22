import { lazy, Suspense, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAtom } from '@effect/atom-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { TabBar, type TabOption } from '@/components/ui/tab-bar'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { featureCenter } from '@/lib/featureBounds'
import { downloadText } from '@/lib/download'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { localDayOf } from '@/lib/state/clock'
import { setRecordIds } from '../block-planning/edits'
import type { PlanningEditor } from '../block-planning/interface/commands'
import { nearbyHistorySummary } from '../block-planning/nearbyHistory'
import { shapeSignature } from '../block-planning/records'
import { changeParts, rememberPick, updateCheck, type ProjectParts, type Workspace } from '../block-planning/store'
import { sendBlocks, type PlanBlocksForEditor } from '../dev-cutblock/transfer'
import { Access } from './Access'
import Answers, { Headline } from './Answers'
import { answersText, spoken } from './answers'
import { withAutomatic } from './auto/notes'
import { Checks } from './Checks'
import type { LawSection } from './law'
import { Lookups } from './Lookups'
import { Overview } from './Overview'
import { Roads } from './Roads'
import { withoutRuling, withRuling } from './rulings'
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
import { useAnswers } from './useAnswers'
import { useFacts } from './useFacts'
import { planSectionAtom, type PlanSection } from './state/web'

const Law = lazy(() => import('./Law'))
const Sales = lazy(() => import('./sales/Sales'))
const ha = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ha'
const editor = FORESTRY_PLANNERS.blocks.href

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

export default function WorkingBlock({ workspace, refresh }: { workspace: Workspace; refresh: () => void }) {
  const { project, plan, rows, rulings } = workspace
  const facts = useFacts(workspace)
  const { assume, area } = useMyDefaults()
  const known = useMemo(() => withAutomatic(plan, rows, facts, assume), [plan, rows, facts, assume])
  const projectId = project.id
  const navigate = useNavigate()
  const { state } = useLocation()
  const [requested, setRequested] = useState<PickedBlock | undefined>(() =>
    state?.projectId === projectId ? state.pick : project.pick,
  )
  // The workspace bar and the browser's back button choose a block through the page's address state.
  const [followed, setFollowed] = useState(state?.pick)
  if (state?.pick !== followed) {
    setFollowed(state?.pick)
    if (state?.pick && state.projectId === projectId) setRequested(state.pick)
  }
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
  /** The button already said to design the road or measure the watershed. */
  const startsAtOnce = (tool: Check) => tool === 'road-design' || tool === 'eca'
  function edit(step: PlanningEditor, impact = false) {
    navigate(editor, { state: { projectId, pick, forestryStep: step, impact } })
  }
  function check(tool: Check | 'impact') {
    if (tool === 'impact') return edit('compare', true)
    navigate('/dev/forestry/' + tool, {
      state: {
        forestryRequest: {
          ...checkRequest(projectId, rows, pick, tool),
          ...(startsAtOnce(tool) ? { start: true } : {}),
        },
      },
    })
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
  const saved = currentNotes(known, plan, pick)
  const everyAnswer = useAnswers(plan, known, facts, rulings, schedule.id)
  const answers = everyAnswer.get(block.id) ?? []
  const [saving, setSaving] = useState(false)
  /** `added` names a schedule the edit makes, to show when the plan is read back. */
  async function change(edit: (parts: ProjectParts) => ProjectParts, added?: string) {
    if (saving) return
    setSaving(true)
    setFailure('')
    try {
      let shown = pick
      await changeParts(project, (parts) => {
        const next = edit(parts)
        const made = next.plan.schedules.find((s) => s.name === added && !plan.schedules.some((o) => o.id === s.id))
        shown = (made && selection(next.plan, block.id, made.id)?.pick) ?? pick
        return { ...next, pick: shown }
      })
      if (shown !== pick) navigate('.', { replace: true, state: { projectId, pick: shown } })
      refresh()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not save the change. Reload the project and try again.')
    } finally {
      setSaving(false)
    }
  }
  // Shown to whoever plans timber sales, or whose blocks are on BC Timber Sales ground.
  const sellsTimber =
    Boolean(plan.sales) || area?.kind === 'bcts' || facts.some((f) => f.place?.operatingArea !== undefined)
  const history = nearbyHistorySummary(plan)
  const [comparing, setComparing] = useState(false)
  const comparison = known.some((note) => note.pick.blockId === block.id) ? compareChecks(plan, block.id, known) : []
  const review = plan.schedules.find((s) => s.id === plan.reviewSchedule)!
  // One section at a time, in the order the work goes, so nothing is far down the page.
  const [wanted, setSection] = useAtom(planSectionAtom)
  const open = answers.filter((a) => ['short', 'settle'].includes(spoken(a).verdict)).length
  const sections: TabOption<PlanSection>[] = [
    { value: 'block', label: 'Block' },
    { value: 'roads', label: 'Roads' },
    { value: 'rules', label: 'Rules', badge: open || undefined },
    { value: 'legal', label: 'Legal review' },
    ...(plan.blocks.length > 1 ? [{ value: 'all' as const, label: 'All blocks', badge: plan.blocks.length }] : []),
    ...(sellsTimber ? [{ value: 'sales' as const, label: 'Timber sales', badge: plan.sales?.length }] : []),
  ]
  const section = sections.some((s) => s.value === wanted) ? wanted : 'block'
  return (
    <>
      {requested && !picked && (
        <p className="mb-3 text-sm text-warning" role="status">
          Your last selection changed. Check the block and schedule below.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1fr_auto] lg:items-end lg:gap-5">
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
        <div className="flex items-center gap-3 text-sm col-span-2 lg:col-span-1">
          <Footprint geometry={shape.geometry} />
          <div className="min-w-0">
            <p className="font-medium">
              {year === null ? 'No effective harvest' : 'Harvest in ' + year} · {ha(hectares)} gross
            </p>
            <p className="text-xs text-muted-foreground">
              {shape.name} · {block.source || plan.area.source}
            </p>
          </div>
        </div>
      </div>
      <Headline name={block.name} answers={answers} />
      <Lookups
        key={schedule.id}
        projectId={projectId}
        plan={plan}
        blockId={block.id}
        scheduleId={schedule.id}
        facts={facts}
      />
      {failure && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {failure}
        </p>
      )}
      <TabBar
        label="Plan sections"
        variant="underline"
        idPrefix="plan"
        className="mt-4"
        value={section}
        options={sections}
        onChange={setSection}
      />
      <div role="tabpanel" id={'plan-panel-' + section} aria-labelledby={'plan-tab-' + section} className="pt-4">
        {section === 'block' && (
          <div className="grid gap-5 md:grid-cols-2 md:gap-8">
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Design</h2>
                <span className="text-xs text-muted-foreground">
                  {plan.blocks.length} {plan.blocks.length === 1 ? 'block' : 'blocks'} · {plan.baseline.length} past
                  disturbances
                </span>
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
              <section aria-label="Look around this block">
                <h2 className="text-lg font-semibold">Look around this block</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  These open at the block. What you find there stays in the tool.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {centre &&
                    [
                      { name: 'Fish habitat', to: `fish-habitat?at=${centre[0].toFixed(5)},${centre[1].toFixed(5)}` },
                      {
                        name: 'Historic air photos',
                        to: `airphotos?at=${centre[0].toFixed(5)},${centre[1].toFixed(5)}`,
                      },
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
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">Check this block</h2>
              {active ? (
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
              ) : (
                <p className="mt-3 text-sm" role="status">
                  {year === null
                    ? 'Choose a schedule with an effective cut or edit its timing to assess this block.'
                    : 'The selected footprint has no measurable area. Edit the block first.'}
                </p>
              )}
              {comparison.some((row) => row.observations.length > 0) && (
                <section aria-label="Saved checks" className="mt-4 border-t pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={comparing}
                      onClick={() => setComparing(!comparing)}
                    >
                      {comparing ? 'Hide comparison' : 'Compare saved checks'}
                    </Button>
                    <button
                      type="button"
                      className="text-sm font-medium text-primary underline"
                      onClick={() =>
                        downloadText(
                          checksText(block.name, block.source || plan.area.source, comparison) +
                            '\n' +
                            answersText(answers, schedule.name) +
                            '\n',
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
            </div>
          </div>
        )}
        {section === 'roads' && <Access plan={plan} blockId={block.id} scheduleId={schedule.id} facts={facts} />}
        {section === 'roads' && (
          <Roads
            workspace={workspace}
            chosen={current}
            draw={() => edit('blocks')}
            design={active ? () => check('road-design') : undefined}
            refresh={(next) => {
              if (next) setRequested(next)
              refresh()
            }}
          />
        )}
        {section === 'rules' && (
          <Answers
            key={block.id + schedule.id}
            name={block.name}
            schedule={schedule.name}
            answers={answers}
            busy={saving}
            give={(answer, verdict, words) =>
              void change((parts) => ({
                ...parts,
                rulings: withRuling(parts.rulings, {
                  blockId: block.id,
                  topic: answer.topic,
                  verdict,
                  words,
                  date: localDayOf(Date.now()),
                  footprint: shapeSignature(shape.geometry),
                  replaced: answer.verdict,
                }),
              }))
            }
            withdraw={(topic) =>
              void change((parts) => ({ ...parts, rulings: withoutRuling(parts.rulings, block.id, topic) }))
            }
            statePlan={(id, amendment) =>
              void change((parts) => ({
                ...parts,
                plan: setRecordIds(parts.plan, block.id, {
                  fsp: {
                    id,
                    amendment,
                    basis: 'fdu-layer',
                    note: 'Chosen on the Forestry page',
                    statedOn: localDayOf(Date.now()),
                  },
                }),
              }))
            }
            openReview={law}
            openCheck={check}
          />
        )}
        {section === 'legal' && (
          <Suspense
            fallback={
              <p role="status" className="text-sm">
                Reading the legal review…
              </p>
            }
          >
            <Law plan={plan} blockId={block.id} scheduleId={schedule.id} open={law} />
          </Suspense>
        )}
        {section === 'all' && (
          <Overview
            projectId={projectId}
            plan={plan}
            rows={known}
            facts={facts}
            answers={everyAnswer}
            scheduleId={schedule.id}
            blockId={block.id}
            choose={(id) => {
              choose(id, schedule.id)
              setSection('rules')
            }}
            busy={saving}
            change={change}
          />
        )}
        {section === 'sales' && (
          <Suspense fallback={null}>
            <Sales
              key={projectId}
              plan={plan}
              rows={known}
              answers={everyAnswer}
              scheduleId={schedule.id}
              blockId={block.id}
              choose={(id) => {
                choose(id, schedule.id)
                setSection('rules')
              }}
              busy={saving}
              change={(edit) => change((parts) => ({ ...parts, plan: edit(parts.plan) }))}
            />
          </Suspense>
        )}
      </div>
    </>
  )
}
