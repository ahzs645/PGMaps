import type { ComponentProps, ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { ThemeModeButton } from '@/components/interfaces/ThemeModeButton'
import { WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { StyledSelect } from '@/components/ui/styled-select'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { cn } from '@/lib/utils'
import { corridorLink, corridorPath, corridorViews, type CorridorView } from './views'
import './shell.css'

/** Around each Corridor view: the site's colours, light or dark, for the page and everything it opens. */
export function CorridorWorkspace({
  className,
  children,
}: Pick<ComponentProps<typeof WorkspaceProvider>, 'className' | 'children'>) {
  const { resolvedTheme } = useTheme()
  return (
    <WorkspaceProvider
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      responsive="viewport"
      placement="viewport"
      className={className}
    >
      {children}
    </WorkspaceProvider>
  )
}

/** The menu of the other views. */
export function CorridorViewMenu({
  view,
  onView,
  linkFor,
  className,
}: {
  view: CorridorView
  /** For a view with work to stop before it leaves. By default the link is followed. */
  onView?: (view: CorridorView) => void
  /** An explicit handoff can carry the current selection to a compatible view. */
  linkFor?: (view: CorridorView) => string | undefined
  className?: string
}) {
  const navigate = useNavigate()
  return (
    <StyledSelect
      className={cn('cv-view', className)}
      aria-label="Corridor view"
      value={view}
      onValueChange={(value) => {
        const next = corridorViews.find(({ id }) => id === value)?.id
        if (!next || next === view) return
        if (onView) onView(next)
        else void navigate(linkFor?.(next) ?? corridorLink(next))
      }}
    >
      {corridorViews.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </StyledSelect>
  )
}

/** The bar on top of every Corridor view: the way back, what the view adds, then its actions and light or dark. */
export function CorridorHeader({
  back = { to: corridorPath, label: 'Back to corridor replay' },
  className,
  children,
}: {
  /** `null` where the page has its own way back. `text` shows beside the arrow. */
  back?: { to: string; label: string; text?: string } | null
  className?: string
  children: ReactNode
}) {
  return (
    <header className={cn('cv-bar', className)}>
      {back && (
        <Link className="cv-back" to={back.to} aria-label={back.label} title={back.label}>
          <ArrowLeft size={16} aria-hidden="true" />
          {back.text && <span>{back.text}</span>}
        </Link>
      )}
      {children}
      <ThemeModeButton className="cv-theme" />
    </header>
  )
}
