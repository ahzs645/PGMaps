import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { usePlanWorkspace } from '@/components/forestry/PlanWorkspace'
import { Button } from '@/components/ui/button'
import { PageBackLink } from './PageBackLink'

/**
 * The way back to the forestry hub. `icon` sits in a tool's sidebar or workspace header;
 * `text` heads a scrolling page, where there is room to spell it out.
 */
export function ForestryBackLink({
  variant = 'icon',
  className,
  onReturn,
}: {
  variant?: 'icon' | 'text'
  className?: string
  onReturn?: () => void
}) {
  const workspace = usePlanWorkspace()
  // `className` styles the text link only; the icon button keeps its own size.
  if (variant === 'text')
    return (
      <PageBackLink to="/dev/forestry" className={className}>
        Forestry tools
      </PageBackLink>
    )
  // The workspace's Plan tab is the way back, and saves the tool's work first.
  if (workspace) return null
  return (
    <Button variant="ghost" size="icon-field" asChild>
      <Link
        to="/dev/forestry"
        onClick={(e) => {
          if (onReturn && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
            e.preventDefault()
            onReturn()
          }
        }}
        aria-label="Back to forestry tools"
        title="Forestry tools"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
      </Link>
    </Button>
  )
}
