import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useParams } from 'react-router-dom'
import { projectCatalogDestination } from '@/lib/projectCollections'

/**
 * Return to the project’s catalog folder, or the catalog for ungrouped projects.
 */
export function ProjectBackButton({
  onBack,
  className,
  label,
  iconOnly,
}: {
  onBack: () => void
  className?: string
  label?: string
  /** The arrow alone, left of a title that would otherwise sit under the button. */
  iconOnly?: boolean
}) {
  const { projectSlug } = useParams<{ projectSlug?: string }>()
  const destination = projectCatalogDestination(projectSlug)
  const name = label ?? destination.label
  if (iconOnly)
    return (
      <Button
        variant="ghost"
        size="icon-field"
        type="button"
        onClick={onBack}
        aria-label={name}
        title={name}
        className={className}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
      </Button>
    )
  return (
    <Button variant="outline" size="field" touchSize="default" type="button" onClick={onBack} className={className}>
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
      {name}
    </Button>
  )
}
