import { createContext, useContext, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { PlanBlock } from './PlanBlockOffer'

/** What the open tool does for the forestry workspace around it. Every part is optional. */
export interface WorkspaceTool {
  /** Save what is finished before another tab opens. Throws to stay, with the reason. May give a note to show. */
  leave?: () => Promise<string | void> | string | void
  /** Show another block or schedule in place. Without it the workspace opens the tool again. */
  pick?: (pick: Pick<PlanBlock, 'blockId' | 'scheduleId'>) => void
  /** Show one of the tabs this tool covers itself. */
  open?: (tab: string) => void
}

export interface PlanWorkspace {
  /** Whether a tool may read the plan's block as it opens, or waits to be asked. */
  autoOpen: () => boolean
  attach: (tool: RefObject<WorkspaceTool>) => () => void
  /** Which of its tabs a tool that covers several is showing. */
  report: (tab: string | null) => void
}

// The site provides this only while the combined workspace is on. Without it every tool is on its own.
export const PlanWorkspaceContext = createContext<PlanWorkspace | null>(null)
export const usePlanWorkspace = () => useContext(PlanWorkspaceContext)

/** Joins the workspace while this tool is open. Does nothing when the tool is open on its own. */
export function useWorkspaceTool(tool: WorkspaceTool, tab: string | null = null) {
  const workspace = usePlanWorkspace()
  const latest = useRef(tool)
  useLayoutEffect(() => {
    latest.current = tool
  })
  useEffect(() => workspace?.attach(latest), [workspace])
  useEffect(() => {
    workspace?.report(tab)
    return () => workspace?.report(null)
  }, [workspace, tab])
}
