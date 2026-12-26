import { lazy, Suspense, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAtom } from '@effect/atom-react'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { TabBar, type TabOption } from '@/components/ui/tab-bar'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { featureCenter } from '@/lib/featureBounds'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { downloadText } from '@/lib/download'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { localDayOf } from '@/lib/state/clock'
import { setEntry, setRecordIds } from '../block-planning/edits'
import { entryOf } from '../block-planning/fieldPlan'
import type { PlanningEditor } from '../block-planning/interface/commands'
import { nearbyHistorySummary } from '../block-planning/nearbyHistory'
import { shapeSignature } from '../block-planning/records'
import { changeParts, rememberPick, updateCheck, type ProjectParts, type Workspace } from '../block-planning/store'
import { sendBlocks, type PlanBlocksForEditor } from '../dev-cutblock/transfer'
import { Access } from './Access'
import Answers, { Headline } from './Answers.tsx'
import { plansInForce } from '@/lib/legal/ground/fspUnits'
import { answersText, spoken } from './answers'
import { factsFor } from './auto/facts'
import { withAutomatic } from './auto/notes'
import { Checks } from './Checks'
import { alsoCut, withCut, withoutCut, type CutMade } from './cut'
import type { LawSection } from './law'
import { HarvestYear } from './HarvestYear'
import { Lookups } from './Lookups'
import { OfficeOverlaps } from './OfficeOverlaps'
import { Overview } from './Overview'
import { Roads } from './Roads'
import { TOPICS, withoutRuling, withRuling, type Topic } from './rulings'
import {
  checkRequest,
  compareChecks,
  checksText,
  currentNotes,
  projectRoads,
  roadFor,
  samePick,
  selection,
  resolvePick,
  type Check,
  type PickedBlock,
} from './selection'
import { ShapeBlock } from './ShapeBlock'
import { Sketch } from './Sketch'
import { useAnswersUnder } from './useAnswers'
import { useFacts } from './useFacts'
import { planSectionAtom, type PlanSection } from './state/web'

const Law = lazy(() => import('./Law.tsx'))
const Sales = lazy(() => import('./sales/Sales'))
const ha = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ha'
const editor = FORESTRY_PLANNERS.blocks.href
/** What a boundary was cut to leave out, by the rule it fell short of. */
const TAKEN: Partial<Record<Topic, string>> = {
  land: 'the land outside a provincial licence',
  protected: 'the park or reserve',
  oldGrowth: 'the old growth area',
  wildlife: 'the no-harvest habitat',
  published: 'other companies’ blocks',
  riparian: 'the stream reserves',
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
  const answersUnder = useAnswersUnder(plan, known, facts, rulings)
  const everyAnswer = useMemo(() => answersUnder(schedule.id), [answersUnder, schedule.id])
  const answers = everyAnswer.get(block.id) ?? []
  const read = factsFor(facts, block.id, shapeSignature(shape.geometry))
  const ground = read?.ground
  const [writing, setWriting] = useState(false)
  /** The revision last saved here. An edit made before it is read back would look like another tab's. */
  const [stored, setStored] = useState(0)
  const saving = writing || project.revision < stored
  /** `added` names a schedule the edit makes, to show when the plan is read back. */
  async function change(edit: (parts: ProjectParts) => ProjectParts, added?: string) {
    if (saving) return
    setWriting(true)
    setFailure('')
    try {
      let shown = pick
      const { revision } = await changeParts(project, (parts) => {
        const next = edit(parts)
        const made = next.plan.schedules.find((s) => s.name === added && !plan.schedules.some((o) => o.id === s.id))
        // A new boundary changes what the selection stands for, so it is read again from the edited plan.
        const chosen = selection(next.plan, block.id, made?.id ?? schedule.id)
        shown = chosen && !samePick(chosen.pick, pick) ? chosen.pick : pick
        return { ...next, pick: shown }
      })
      setStored(revision)
      if (shown !== pick) navigate('.', { replace: true, state: { projectId, pick: shown } })
      refresh()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not save the change. Reload the project and try again.')
    } finally {
      setWriting(false)
    }
  }
  /** The boundary made by taking closed ground out, while it can still be undone in a press. */
  const [cut, setCut] = useState<Omit<CutMade, 'parts'> & { pick: PickedBlock; what: string }>()
  const undoable = cut?.pick.blockId === block.id && cut.pick.scheduleId === schedule.id && shape.id === cut.shapeId
  const boundary = {
    geometry: shape.geometry,
    hectares,
    road: roadFor(currentNotes(rows, plan, pick), pick)?.geometry,
    followers: alsoCut(plan, block.id, schedule.id),
  }
  const cutTo = (what: string, geometry: typeof shape.geometry) =>
    void change((parts) => {
      const { parts: next, ...made } = withCut(parts, block.id, schedule.id, geometry, 'Without ' + what)
      setCut({ ...made, what, pick })
      return next
    })
  /** Which version of the block the schedule cuts. */
  const useShape = (id: string) =>
    void change((parts) => {
      const entry = { ...(schedule.entries[block.id] ?? entryOf(parts.plan, schedule.id, block.id)) }
      if (id === block.shapes[0].id) delete entry.shape
      else entry.shape = id
      return { ...parts, plan: setEntry(parts.plan, schedule.id, block.id, entry) }
    })
  // Shown to whoever plans timber sales, or whose blocks are on BC Timber Sales ground.
  const sellsTimber =
    Boolean(plan.sales) || area?.kind === 'bcts' || facts.some((f) => f.place?.operatingArea !== undefined)
  const history = nearbyHistorySummary(plan)
  const [comparing, setComparing] = useState(false)
  const comparison = known.some((note) => note.pick.blockId === block.id) ? compareChecks(plan, block.id, known) : []
  const review = plan.schedules.find((s) => s.id === plan.reviewSchedule)!
  // One section at a time, in the order the work goes, so nothing is far down the page.
  const [wanted, setSection] = useAtom(planSectionAtom)
  const open = answers.filter((a) => !a.known && ['short', 'settle'].includes(spoken(a).verdict)).length
  const sections: TabOption<PlanSection>[] = [
    { value: 'block', label: 'Block' },
    { value: 'roads', label: 'Roads' },
    { value: 'rules', label: 'Rules', badge: open || undefined },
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
        <SelectField
          className={FORM_ROW_INPUT_CLASS}
          label="Working block"
          value={block.id}
          onValueChange={(v) => choose(v, schedule.id)}
        >
          {plan.blocks.map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          className={FORM_ROW_INPUT_CLASS}
          label="Harvest schedule"
          value={schedule.id}
          onValueChange={(v) => choose(block.id, v)}
        >
          {plan.schedules.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <div className="col-span-2 flex items-center gap-1 text-sm lg:col-span-1 lg:min-h-9">
          {[
            ha(hectares),
            year === null ? 'No effective harvest' : 'Harvest in ' + year,
            ...(shape.id === block.shapes[0].id ? [] : [shape.name]),
          ].join(' · ')}
          <HarvestYear
            plan={plan}
            scheduleId={schedule.id}
            blockId={block.id}
            busy={saving}
            save={(edit) => void change((parts) => ({ ...parts, plan: edit(parts.plan) }))}
          />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Headline name={block.name} answers={answers} unread={!read} />
        <Lookups
          key={schedule.id}
          projectId={projectId}
          plan={plan}
          blockId={block.id}
          scheduleId={schedule.id}
          facts={facts}
          asked={undoable ? shapeSignature(shape.geometry) : undefined}
        />
      </div>
      {undoable && (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <p className="min-w-0">
            {block.name} is now {ha(hectares)}, without {cut.what}.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => void change((parts) => withoutCut(parts, block.id, schedule.id, cut))}
          >
            Undo
          </Button>
        </div>
      )}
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
                  {plan.blocks.length} {plan.blocks.length === 1 ? 'block' : 'blocks'} ·{' '}
                  {plan.baseline.length ? `${plan.baseline.length} past disturbances` : 'no past disturbances loaded'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => edit('blocks')}>
                  Edit blocks
                </Button>
                <Button size="sm" variant="outline" onClick={() => edit('schedules')}>
                  Edit schedules
                </Button>
                <Button size="sm" variant="outline" onClick={() => edit('compare')}>
                  Compare patches
                </Button>
                <Button size="sm" variant="outline" onClick={reshape}>
                  Reshape or split
                </Button>
              </div>
              {block.shapes.length > 1 && (
                <SelectField
                  className={FORM_ROW_INPUT_CLASS}
                  label="Boundary in this schedule"
                  value={shape.id}
                  disabled={saving}
                  onValueChange={useShape}
                >
                  {block.shapes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {ha(blockAreaHa(s.geometry))}
                    </option>
                  ))}
                </SelectField>
              )}
              <Sketch plan={plan} blockId={block.id} scheduleId={schedule.id} facts={read} />
              {active && read && (
                <ShapeBlock
                  key={block.id + schedule.id + shape.id}
                  facts={read}
                  boundary={boundary}
                  busy={saving}
                  cut={cutTo}
                />
              )}
              <p className="text-xs text-muted-foreground">
                {shape.name}. {block.source || plan.area.source}
                {history && <> {history}</>}
              </p>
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
        {section === 'roads' && (
          <Access plan={plan} blockId={block.id} scheduleId={schedule.id} facts={facts} rows={rows} />
        )}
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
            answers={answers}
            units={plansInForce(ground) ?? []}
            ground={ground}
            busy={saving}
            boundary={boundary}
            cut={(topic, geometry) => cutTo(TAKEN[topic] ?? TOPICS[topic].toLowerCase(), geometry)}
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
        {section === 'rules' && <OfficeOverlaps geometry={shape.geometry} />}
        {section === 'rules' && (
          <Suspense fallback={null}>
            <Law
              plan={plan}
              blockId={block.id}
              scheduleId={schedule.id}
              known={{ ground, fsp: answers.find((a) => a.topic === 'fsp')?.plan }}
              busy={saving}
              open={law}
              change={(edit) => void change((parts) => ({ ...parts, plan: edit(parts.plan) }))}
            />
          </Suspense>
        )}
        {section === 'all' && (
          <Overview
            projectId={projectId}
            plan={plan}
            rows={known}
            facts={facts}
            answers={answersUnder}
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
