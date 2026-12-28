import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAtomValue } from '@effect/atom-react'
import { Check, ChevronDown, LayoutGrid } from 'lucide-react'
import { useClearOfSiteToolbar } from '@/components/interfaces/WorkspaceHeader'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { useNotifications } from '@/components/ui/notification'
import { TabBar } from '@/components/ui/tab-bar'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { ToolState } from '@/lib/state/web/ToolState'
import { loadWorkspace, rememberPick } from '../../block-planning/store'
import { currentNotes, selection, workingSelection } from '../selection'
import { liveWorkspaceAtom } from '../state/web'
import { setWorkspaceMode } from './mode'
import { atHref, tabAt, tabState, WORKSPACE_TABS, type WorkspaceTab } from './tabs'
import type { OpenTool } from './WorkspaceMode'

const said = (e: unknown) => (e instanceof Error ? e.message : 'This work could not be saved.')

function Bar({ open, reported }: { open: OpenTool; reported: string | null }) {
  const { workspace, failed } = useAtomValue(liveWorkspaceAtom)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const notifications = useNotifications()
  const [moving, setMoving] = useState(false)
  const [stopped, setStopped] = useState<{ why: string; onward: () => Promise<void> } | null>(null)
  const planRow = useRef<HTMLDivElement>(null)
  const clear = useClearOfSiteToolbar(planRow)
  const here = tabAt(pathname, reported)
  const chosen = workspace && workingSelection(workspace.plan, workspace.project.pick)
  const kept = new Set(
    workspace && chosen ? currentNotes(workspace.rows, workspace.plan, chosen.pick).map((note) => note.tool) : [],
  )

  /** Lets the open tool save first. When it cannot, the person decides. */
  async function move(onward: () => Promise<void>) {
    if (moving) return
    setMoving(true)
    setStopped(null)
    try {
      const note = await open.current?.current.leave?.()
      if (note) notifications.push({ id: 'forestry-workspace', message: note })
    } catch (e) {
      setStopped({ why: said(e), onward })
      setMoving(false)
      return
    }
    await finish(onward)
  }
  async function finish(onward: () => Promise<void>) {
    setMoving(true)
    setStopped(null)
    try {
      await onward()
    } catch (e) {
      notifications.push({ id: 'forestry-workspace', tone: 'error', message: said(e) })
    } finally {
      setMoving(false)
    }
  }
  // Read again after the open tool saved: a tab opens on what is stored, never on what the bar last drew.
  const goTo = (tab: WorkspaceTab) => async () => navigate(tab.href, { state: tabState(tab, await loadWorkspace()) })
  function show(tab: WorkspaceTab) {
    const tool = open.current?.current
    if (tool?.open && atHref(tab, pathname)) tool.open(tab.id)
    else if (tab !== here || !atHref(tab, pathname)) void move(goTo(tab))
  }
  function choose(blockId: string, scheduleId: string) {
    const tool = open.current?.current
    if (tool?.pick) return tool.pick({ blockId, scheduleId })
    void move(async () => {
      const { project, plan, rows } = await loadWorkspace()
      const next = selection(plan, blockId, scheduleId)
      if (!next) throw Error('That block is no longer in the plan.')
      await rememberPick(project, next.pick)
      if (!here || !atHref(here, pathname)) return
      // Nothing to check without a harvest: the plan says what is missing.
      const tab = here.check && !next.active ? WORKSPACE_TABS[0] : here
      navigate(tab.href, {
        replace: true,
        state: tabState(tab, { project: { ...project, pick: next.pick }, plan, rows }),
      })
    })
  }
  const facts =
    chosen &&
    (chosen.active
      ? `${chosen.hectares.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha · ${chosen.active.year}`
      : 'No harvest here')
  const blockChoice = {
    'aria-label': 'Working block',
    title: workspace && chosen ? `${workspace.project.name} · ${chosen.block.name}` : undefined,
    disabled: moving,
    value: chosen?.block.id,
    onValueChange: (id: string) => chosen && choose(id, chosen.schedule.id),
    options: workspace?.plan.blocks.map((b) => ({ value: b.id, label: b.name })),
  }
  const scheduleChoice = {
    'aria-label': 'Harvest schedule',
    title: chosen?.schedule.name,
    disabled: moving,
    value: chosen?.schedule.id,
    onValueChange: (id: string) => chosen && choose(chosen.block.id, id),
    options: workspace?.plan.schedules.map((s) => ({ value: s.id, label: s.name })),
  }
  return (
    <nav
      aria-label="Forestry workspace"
      data-testid="forestry-workspace"
      className="shrink-0 border-b bg-background pt-[env(safe-area-inset-top)] text-foreground md:pt-0"
    >
      <div className="flex flex-wrap items-center gap-x-3 md:h-12 md:flex-nowrap md:px-3">
        {/* On a phone this row sits between the site's floating menu and search buttons. */}
        <div
          ref={planRow}
          style={{ paddingLeft: clear.start || undefined, paddingRight: clear.end || undefined }}
          className="flex h-16 min-w-0 shrink-0 basis-full items-center gap-2 px-3 md:h-auto md:basis-auto md:px-0"
        >
          {workspace && chosen ? (
            <>
              <div className="hidden items-center gap-2 md:flex">
                <StyledSelect {...blockChoice} className="h-8 w-36 text-xs font-medium" />
                <StyledSelect {...scheduleChoice} className="h-8 w-32 text-xs" />
              </div>
              {/* A phone's row has room for one button, which names both and opens both. */}
              <div className="flex min-w-0 flex-1 md:hidden">
                <ToolbarPopover
                  label="Block and schedule"
                  variant="ghost"
                  width={280}
                  buttonSize="default"
                  buttonClassName="min-w-0 max-w-full shrink justify-start"
                  icon={
                    <span className="grid min-w-0 text-left leading-tight">
                      <span className="truncate text-xs font-medium">{chosen.block.name}</span>
                      <span className="truncate text-2xs font-normal text-muted-foreground">
                        {chosen.schedule.name} · {chosen.active?.year ?? 'not cut'}
                      </span>
                    </span>
                  }
                  caption={<ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />}
                >
                  {(close) => (
                    <div className="grid gap-3 p-1">
                      {[blockChoice, scheduleChoice].map((choice) => (
                        <div key={choice['aria-label']} className="grid gap-1 text-xs">
                          <span className="font-medium">{choice['aria-label']}</span>
                          <StyledSelect
                            {...choice}
                            onValueChange={(id) => {
                              close()
                              choice.onValueChange(id)
                            }}
                          />
                        </div>
                      ))}
                      <p className="text-xs text-muted-foreground">{facts}</p>
                    </div>
                  )}
                </ToolbarPopover>
              </div>
              <span className="hidden whitespace-nowrap text-2xs text-muted-foreground xl:inline">{facts}</span>
            </>
          ) : (
            <span role="status" className="truncate text-xs text-muted-foreground">
              {failed
                ? 'The saved plan could not be read.'
                : workspace
                  ? `${workspace.project.name} · no blocks yet`
                  : 'Opening your plan…'}
            </span>
          )}
        </div>
        <TabBar
          label="Forestry workspace"
          variant="underline"
          className="min-w-0 flex-1 self-stretch border-b-0 [scrollbar-width:none]"
          value={here?.id ?? ''}
          onChange={(id) => show(WORKSPACE_TABS.find((tab) => tab.id === id)!)}
          options={WORKSPACE_TABS.map((tab) => {
            const saved = Boolean(tab.check && kept.has(tab.check))
            return {
              value: tab.id,
              label: tab.label,
              marker: saved ? <Check className="size-3.5 text-success" aria-hidden="true" /> : undefined,
              ariaLabel: saved ? `${tab.label}, result kept` : undefined,
            }
          })}
          getTabProps={(option) => ({
            title: WORKSPACE_TABS.find((tab) => tab.id === option.value)?.title,
            'aria-disabled': moving || undefined,
          })}
        />
        <Button
          size="sm"
          variant="ghost"
          className="mx-1 shrink-0"
          aria-label="Use separate tools"
          title="Leave the workspace. Your plan and this tool stay as they are."
          onClick={() => setWorkspaceMode(false)}
        >
          <LayoutGrid aria-hidden="true" />
          <span className="hidden xl:inline">Separate tools</span>
        </Button>
      </div>
      {stopped && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-t px-3 py-1.5 text-xs text-destructive">
          <span className="min-w-0 grow basis-60">{stopped.why}</span>
          <Button size="xs" variant="outline" onClick={() => setStopped(null)}>
            Stay here
          </Button>
          <Button size="xs" variant="outline" onClick={() => void finish(stopped.onward)}>
            Leave without saving
          </Button>
        </div>
      )}
    </nav>
  )
}

export default function WorkspaceBar(props: { open: OpenTool; reported: string | null }) {
  return (
    <ToolState>
      <Bar {...props} />
    </ToolState>
  )
}
