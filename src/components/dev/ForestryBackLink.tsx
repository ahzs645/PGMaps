import { usePlanWorkspace } from '@/components/forestry/PlanWorkspace'
import { PageBackLink } from './PageBackLink'

/** The way back to the forestry hub, in a tool's sidebar, workspace header or page head. */
export function ForestryBackLink({ onReturn }: { onReturn?: () => void }) {
  // The workspace's Plan tab is the way back, and saves the tool's work first.
  if (usePlanWorkspace()) return null
  return (
    <PageBackLink
      to="/dev/forestry"
      label="forestry tools"
      onClick={(e) => {
        if (onReturn && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
          e.preventDefault()
          onReturn()
        }
      }}
    />
  )
}
