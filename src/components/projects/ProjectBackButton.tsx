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
}: {
  onBack: () => void
  className?: string
  label?: string
}) {
  const { projectSlug } = useParams<{ projectSlug?: string }>()
  const destination = projectCatalogDestination(projectSlug)
  return (
    <Button variant="outline" size="field" touchSize="default" type="button" onClick={onBack} className={className}>
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
      {label ?? destination.label}
    </Button>
  )
}
