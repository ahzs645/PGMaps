import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import type { BuilderLocation } from '../builder'
import { areaLabel, hasStatement, type LocationStatement } from '../localGovernments'
import { organizations, type OrgRecord } from '../organizations'

const NEARBY_SHOWN = 3
const orgById = new Map(organizations.map((org) => [org.id, org]))

const scopeText = ({ scope, distanceKm }: LocationStatement) =>
  scope === 'municipality'
    ? 'This municipality'
    : scope === 'regional-district'
      ? 'This regional district'
      : `${distanceKm! < 1 ? 'Under 1' : Math.round(distanceKm!)} km away`

function Statement({ statement, onQuote }: { statement: LocationStatement; onQuote: (org: OrgRecord) => void }) {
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <ExternalLink href={site?.sourceUrl ?? org.sourceUrl}>
          {org.name} source{org.sourceDate ? `, ${org.sourceDate}` : ''}
        </ExternalLink>
        {quoted && (
          <TextButton onClick={() => onQuote(org)} aria-label={`Quote ${org.name} in my draft`}>
            Quote it in my draft
          </TextButton>
        )}
      </div>
    </li>
  )
}

/** The exact words the local government and nearby organizations publish, beside the location they are about. */
export function LocalStatements({
  location,
  open,
  onQuote,
}: {
  location: BuilderLocation
  /** Open from the start where the quotes are the best there is. */
  open: boolean
  onQuote: (org: OrgRecord) => void
}) {
  const [chosen, setChosen] = useState<boolean | null>(null)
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
  const names = [areas.municipality, areas.regionalDistrict].filter((name) => name !== null).map(areaLabel)
  return (
    <div className="border-t">
      <DisclosureRow
        title="What local governments and others say here"
        open={chosen ?? open}
        onOpenChange={setChosen}
        className="py-1 text-xs font-medium"
        contentClassName="font-normal"
      >
        <p className="text-xs leading-5 text-muted-foreground">
          {names.length
            ? `In ${names.join(', ')}. Each organization speaks for itself; a Nation’s own guidance comes first.`
            : 'This point is outside every B.C. regional district. The sources here cover British Columbia only.'}
        </p>
        <ul>
          {[...local, ...nearby.slice(0, NEARBY_SHOWN)].map((statement) => (
            <Statement key={statement.orgId} statement={statement} onQuote={onQuote} />
          ))}
        </ul>
        {nearby.length > NEARBY_SHOWN && (
          <DisclosureRow title={`${nearby.length - NEARBY_SHOWN} more organizations within 10 km`}>
            <ul>
              {nearby.slice(NEARBY_SHOWN).map((statement) => (
                <Statement key={statement.orgId} statement={statement} onQuote={onQuote} />
              ))}
            </ul>
          </DisclosureRow>
        )}
        {missing.length > 0 && (
          <InlineAlert>
            No acknowledgment is on record here for {missing.join(' or ')}. That is a gap in this list, not a sign that
            no Nation has a relationship with the place.
          </InlineAlert>
        )}
      </DisclosureRow>
    </div>
  )
}
