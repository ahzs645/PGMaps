import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAtomSet } from '@effect/atom-react'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { planSectionAtom, workspaceAtom } from './state/web'
import { Arriving } from './Arriving'
import { Defaults } from './Defaults'
import { parseDesign } from './design'
import { Roads } from './Roads'
import { Start } from './Start'
import { Projects } from './Projects'
import { downloadText } from '@/lib/download'
import { useFacts } from './useFacts'
import { changeProject, type ProjectInfo } from '../block-planning/store'
import { practicePlan, scenarioDetails, scenarios, type Scenario } from './scenarios'

const PlanningReport = lazy(() => import('./report/PlanningReport'))
// The rules, the public records and the geometry they need load only with a block to work on.
const WorkingBlock = lazy(() => import('./WorkingBlock'))
const editor = FORESTRY_PLANNERS.blocks.href

/** Opens a practice plan as a project of its own. The work already here stays in the project list. */
function Examples({ project, opened }: { project: ProjectInfo; opened: () => void }) {
  const [which, setWhich] = useState<Scenario>('princeGeorge')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  async function open() {
    setBusy(true)
    setFailure('')
    try {
      await changeProject(project, {
        kind: 'create',
        file: { name: scenarios[which], plan: await practicePlan(which), rows: [] },
      })
      opened()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not open the example.')
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      <SelectField
        className={FORM_ROW_INPUT_CLASS}
        label="Practice with an example plan"
        value={which}
        onValueChange={(v) => setWhich(v as Scenario)}
      >
        {Object.entries(scenarios).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <p className="text-sm text-muted-foreground">{scenarioDetails[which]}</p>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void open()}>
        Open example plan
      </Button>
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
    </div>
  )
}

function CurrentPlan({ links }: { links?: ReactNode }) {
  const { data: workspace, loading, error, retry } = useRead(workspaceAtom)
  const facts = useFacts(workspace)
  const [report, setReport] = useState(false)
  const setSection = useAtomSet(planSectionAtom)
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
            if (design.road) setSection('roads')
            setArrived(revision)
            retry()
          }}
        />
      )}
      <div className="lg:flex lg:flex-wrap lg:items-end lg:gap-x-6">
        {!error && workspace && (
          <Projects
            key={workspace.project.id + '-' + workspace.project.revision}
            workspace={workspace}
            refresh={retry}
            report={() => setReport(true)}
            links={links}
            examples={plan?.blocks.length ? <Examples project={workspace.project} opened={retry} /> : undefined}
          />
        )}
        <Defaults className={workspace && !error ? 'max-sm:hidden' : undefined} />
      </div>
      {report && workspace && (
        <Suspense fallback={<p role="status">Opening report…</p>}>
          <PlanningReport
            plan={workspace.plan}
            rows={workspace.rows}
            facts={facts}
            rulings={workspace.rulings}
            projectName={workspace.project.name}
            onClose={() => setReport(false)}
          />
        </Suspense>
      )}
      <section
        aria-label="Block plan"
        className="mb-8 rounded-lg border bg-card p-4 text-card-foreground shadow-sm [overflow-wrap:anywhere] sm:px-6 sm:py-5"
      >
        {/* What is open stays put while a save is read back: an open dialog would close with it. */}
        {loading && !workspace ? (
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
            <Suspense fallback={<p role="status">Opening the working block…</p>}>
              <WorkingBlock
                key={workspace.project.id + (workspace.project.revision >= arrived ? arrived : '')}
                workspace={workspace}
                refresh={retry}
              />
            </Suspense>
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
              {workspace && <Examples project={workspace.project} opened={retry} />}
            </div>
          </div>
        )}
      </section>
    </>
  )
}
/** `links` are the page's own ways on, which a phone finds in Manage. */
export default function PlanPanel({ links }: { links?: ReactNode }) {
  return (
    <ToolState>
      <CurrentPlan links={links} />
    </ToolState>
  )
}
