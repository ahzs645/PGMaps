import { Link } from 'react-router-dom'
import type { ElementType } from 'react'
import { ArrowRight } from 'lucide-react'

import { ExternalLink } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'

export type DevSubpage = {
  label: string
  href: string
}

/** The headings of Urban studio's tools list. */
export const URBAN_GROUPS = ['Land and buildings', 'Travel and streets', 'Environment', 'Maps and data'] as const
export type UrbanTool = {
  group: (typeof URBAN_GROUPS)[number]
  /** Words people may search for that the title and description lack. */
  terms: string
  /** When the list should open one part of the tool, under its own name. */
  label?: string
  href?: string
}

export type DevEntry = {
  title: string
  description: string
  href: string
  icon: ElementType
  color: string
  label: string
  /** A short line under the description, such as what the tool makes. */
  detail?: string
  relatedLink?: DevSubpage
  subpages?: DevSubpage[]
  /** Where Urban studio lists this tool. Its search finds every entry, listed or not. */
  urban?: UrbanTool[]
}

/** Stretch the main link over the card, keeping secondary links above it. */
const actionClass =
  'inline-flex items-center gap-1 text-sm font-medium text-primary transition-all after:absolute after:inset-0 after:rounded-lg group-hover:gap-2'

export function DevCard({
  title,
  description,
  href,
  icon: Icon,
  color,
  label,
  detail,
  relatedLink,
  subpages,
}: DevEntry) {
  return (
    <div className="group relative flex h-full flex-col rounded-lg border bg-card p-5 transition-all duration-200 hover:border-primary/50 hover:shadow-lg sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        {/* The tile colour is the tool's own, so it keeps its palette under an Appearance theme. */}
        <div className={cn('fixed-palette flex h-11 w-11 items-center justify-center rounded-lg', color)}>
          <Icon className="h-5 w-5 text-white" />
        </div>
        <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">{label}</span>
      </div>

      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{description}</p>
      {detail && <p className="mt-3 text-xs font-medium text-muted-foreground">{detail}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        {href.startsWith('https://') ? (
          <ExternalLink href={href} aria-label={`Open ${title} (opens in a new tab)`} className={actionClass}>
            Open website
          </ExternalLink>
        ) : (
          <Link to={href} aria-label={`Open ${title}`} className={actionClass}>
            Open dev page
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
        {relatedLink && (
          <ExternalLink href={relatedLink.href} className="relative z-10 text-sm touch:min-h-10">
            {relatedLink.label}
          </ExternalLink>
        )}
      </div>

      {subpages && subpages.length > 0 && (
        <div className="relative z-10 mt-4 border-t pt-4">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Subpages</div>
          <div className="flex flex-wrap gap-2">
            {subpages.map((subpage) => (
              <Link
                key={subpage.href}
                to={subpage.href}
                className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted"
              >
                {subpage.label}
                <ArrowRight className="h-3 w-3" />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
