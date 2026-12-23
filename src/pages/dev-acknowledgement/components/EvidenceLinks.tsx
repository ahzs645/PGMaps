import { ExternalLink } from '@/components/ui/text-button'
import type { BuilderLocation } from '../builder'
import type { RelationshipGraph } from '../types'

export function EvidenceLinks({
  location,
  graph,
  nationId,
}: {
  location: BuilderLocation
  graph: RelationshipGraph | null
  nationId?: string
}) {
  const sourceIds = new Set(
    location.match?.relationships
      .filter((item) => !nationId || item.nationIds.includes(nationId))
      .flatMap((item) => item.sourceRefs) ?? [],
  )
  const sources = graph?.sources.filter((source) => sourceIds.has(source.id)) ?? []
  if (!sources.length)
    return (
      <p className="text-xs leading-5 text-muted-foreground">
        No reviewed source matched. Confirm local guidance before using this in wording.
      </p>
    )
  return (
    <ul className="space-y-1">
      {sources.map((source) => (
        <li key={source.id}>
          <ExternalLink href={source.url} className="break-words">
            {source.title}
          </ExternalLink>
        </li>
      ))}
    </ul>
  )
}
