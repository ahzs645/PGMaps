import { Badge } from '@/components/ui/badge'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import type { BuilderLocation } from '../builder'
import { areaLabel, hasStatement, type LocationStatement } from '../localGovernments'
import { organizations } from '../organizations'

const NEARBY_SHOWN = 3
const orgById = new Map(organizations.map((org) => [org.id, org]))

const scopeText = ({ scope, distanceKm }: LocationStatement) =>
  scope === 'municipality'
    ? 'This municipality'
    : scope === 'regional-district'
      ? 'This regional district'
      : `${distanceKm! < 1 ? 'Under 1' : Math.round(distanceKm!)} km away`

function Statement({ statement }: { statement: LocationStatement }) {
  const org = orgById.get(statement.orgId)
  if (!org) return null
  const site = org.campuses.find((item) => item.name === statement.site)
  const quoted = hasStatement(org)
  return (
    <li className="space-y-1 border-t py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words text-sm font-medium">{org.name}</span>
        <Badge size="xs" tone={statement.scope === 'municipality' ? 'success' : 'neutral'}>
          {scopeText(statement)}
        </Badge>
      </div>
      {quoted ? (
        <blockquote className="border-l-2 border-border pl-3 text-sm leading-6">“{org.statement}”</blockquote>
      ) : (
        <p className="text-xs leading-5 text-muted-foreground">
          {org.note ?? 'No published acknowledgment is on record for this organization.'}
        </p>
      )}
      {quoted && org.statementCaveat && (
        <p className="text-xs leading-5 text-muted-foreground">{org.statementCaveat}</p>
      )}
      <ExternalLink href={site?.sourceUrl ?? org.sourceUrl}>
        {org.name} source{org.sourceDate ? `, ${org.sourceDate}` : ''}
      </ExternalLink>
    </li>
  )
}

/** The exact words the local government and nearby organizations publish, beside the location they are about. */
export function LocalStatements({ location }: { location: BuilderLocation }) {
  const { areas, statements } = location
  if (!areas) return null
  const local = statements.filter((item) => item.scope !== 'nearby')
  const nearby = statements.filter((item) => item.scope === 'nearby')
  const missing = [
    areas.municipality && !local.some((item) => item.scope === 'municipality') && areas.municipality,
    areas.regionalDistrict && !local.some((item) => item.scope === 'regional-district') && areas.regionalDistrict,
  ]
    .filter((name) => typeof name === 'string')
    .map(areaLabel)
  return (
    <section className="rounded-md border bg-card p-4" aria-labelledby="ack-local">
      <h2 id="ack-local" className="text-sm font-semibold">
        What is published for this place
      </h2>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {areas.municipality || areas.regionalDistrict
          ? `In ${[areas.municipality, areas.regionalDistrict]
              .filter((name) => name !== null)
              .map(areaLabel)
              .join(', ')}. Each organization speaks for itself; a Nation’s own guidance comes first.`
          : 'This point is outside every B.C. regional district. The sources here cover British Columbia only.'}
      </p>
      <ul className="mt-1">
        {[...local, ...nearby.slice(0, NEARBY_SHOWN)].map((statement) => (
          <Statement key={statement.orgId} statement={statement} />
        ))}
      </ul>
      {nearby.length > NEARBY_SHOWN && (
        <DisclosureRow title={`${nearby.length - NEARBY_SHOWN} more organizations within 10 km`}>
          <ul>
            {nearby.slice(NEARBY_SHOWN).map((statement) => (
              <Statement key={statement.orgId} statement={statement} />
            ))}
          </ul>
        </DisclosureRow>
      )}
      {missing.length > 0 && (
        <InlineAlert className="mt-2">
          No acknowledgment is on record here for {missing.join(' or ')}. That is a gap in this list, not a sign that no
          Nation has a relationship with the place.
        </InlineAlert>
      )}
    </section>
  )
}
