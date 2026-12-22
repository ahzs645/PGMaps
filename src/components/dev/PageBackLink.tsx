import type { MouseEventHandler } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * The way back, an arrow left of the title: `ToolPageHeader`'s and `MapSidebarShell`'s `back`.
 * `label` names the page it leads to, for the tooltip and screen readers ("Back to forestry tools").
 */
export function PageBackLink({
  to,
  label,
  onClick,
}: {
  to: string
  label: string
  onClick?: MouseEventHandler<HTMLAnchorElement>
}) {
  return (
    <Button variant="ghost" size="icon-field" className="shrink-0" asChild>
      <Link to={to} onClick={onClick} aria-label={`Back to ${label}`} title={`Back to ${label}`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
      </Link>
    </Button>
  )
}

/** Back to `/dev/interface`, the hub for the interface prototypes (palettes, loading, the data table, interactions). */
export const InterfaceBackLink = () => <PageBackLink to="/dev/interface" label="interface prototypes" />

/** Back to `/dev`, the library every dev tool and hub page is listed in. */
export const DevLibraryBackLink = () => <PageBackLink to="/dev" label="Dev library" />
