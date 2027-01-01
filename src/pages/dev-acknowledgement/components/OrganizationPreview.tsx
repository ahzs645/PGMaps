import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { useEffect, useState, type Ref } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { Map as PgMap, MapControls, MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { ExternalLink } from '@/components/ui/text-button'
import { useCopyText } from '../hooks/useCopyText'
import { hasStatement, quoteStatement } from '../localGovernments'
import { inferLocationType, organizations, type OrgCampus, type OrgRecord } from '../organizations'
import { framingLabels, sectorLabels, statementLabel } from '../organizations/labels'
import { LocalMapBoundary } from './LocalMapBoundary'

/** Frames the map around the organization's sites. */
function FitToSites({ sites }: { sites: OrgCampus[] }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !sites.length) return
    fitMapToPoints(
      map,
      sites.map((site) => [site.longitude, site.latitude]),
      { padding: 56, maxZoom: 10, duration: 0, minSpan: 0, pad: 0 },
    )
  }, [map, isLoaded, sites])
  return null
}

function SitesMap({ sites }: { sites: OrgCampus[] }) {
  return (
    <div className="relative h-72 overflow-hidden rounded-md border">
      <LocalMapBoundary>
        <PgMap
          className="h-full"
          center={[sites[0].longitude, sites[0].latitude]}
          zoom={8}
          showStyleLoadingOverlay={false}
          controls={<MapControls position="top-right" showZoom showFullscreen />}
        >
          <FitToSites sites={sites} />
          {sites.map((site, index) => (
            <MapMarker
              key={`${site.name}-${index}`}
              longitude={site.longitude}
              latitude={site.latitude}
              anchor="bottom"
            >
              <MarkerContent>
                <span className="fixed-palette flex size-7 items-center justify-center rounded-full border-2 border-white bg-teal-700 text-xs font-semibold text-white shadow">
                  {index + 1}
                </span>
              </MarkerContent>
            </MapMarker>
          ))}
        </PgMap>
      </LocalMapBoundary>
    </div>
  )
}

const normalizeList = (value: string) =>
  value
    .toLowerCase()
    .replace(/\band\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** One organization: its own words and their source, the names it gives and its sites. */
export function OrganizationPreview({
  orgId,
  headingRef,
  onStart,
  placeCount,
}: {
  orgId: string | null
  headingRef: Ref<HTMLHeadingElement>
  /** Begins a draft in this organization's voice, for its own sites or for the places already chosen. */
  onStart: (org: OrgRecord, ownSites: boolean) => void
  placeCount: number
}) {
  const org = organizations.find((item) => item.id === orgId) ?? null
  const { copy, message } = useCopyText()
  const [showMap, setShowMap] = useState(false)

  if (!org) return <EmptyHint className="py-16">Choose an organization to read its source wording.</EmptyHint>

  // Some records' notes only repeat the names shown below.
  const note = org.note && normalizeList(org.note) !== normalizeList(org.acknowledges.join(' ')) ? org.note : null
  const missing = org.statementKind === 'not_found'
  // Its name over someone else's places would be a claim it never made, so the person says which is meant.
  const choice = placeCount > 0 && org.campuses.length > 0 && org.acknowledges.length > 0

  return (
    <section className="space-y-4 rounded-md border bg-card p-4">
      <div>
        <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
          {org.name}
        </h2>
        <div className="mt-1 flex flex-wrap gap-1">
          <Badge>{sectorLabels[org.sector]}</Badge>
          {!missing && <Badge>{framingLabels[org.framing]}</Badge>}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold">Official source wording</h3>
          <Badge size="xs" tone={org.statementBasis ? 'warning' : 'neutral'}>
            {statementLabel(org)}
          </Badge>
        </div>
        {org.statement ? (
          <blockquote className="border-l-2 border-border pl-3 text-sm leading-6">“{org.statement}”</blockquote>
        ) : (
          <p className="text-sm text-muted-foreground">No official acknowledgement wording found.</p>
        )}
        {org.statementCaveat && <InlineAlert>{org.statementCaveat}</InlineAlert>}
        {note && <p className="text-xs leading-5 text-muted-foreground">{note}</p>}
        <ExternalLink href={org.sourceUrl}>Open source{org.sourceDate ? `, ${org.sourceDate}` : ''}</ExternalLink>
      </div>

      <div className="space-y-1">
        <h3 className="text-xs font-semibold">Names ({org.acknowledges.length})</h3>
        <p className="text-sm leading-6">
          {org.acknowledges.join(', ') || (missing ? 'None on record' : 'Region-wide: no specific Nations')}
        </p>
      </div>

      {!missing && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {hasStatement(org) && (
              <Button size="sm" touchSize="lg" onClick={() => void copy(quoteStatement(org))}>
                Copy the quote
              </Button>
            )}
            {choice ? (
              <>
                <Button variant="outline" size="sm" touchSize="lg" onClick={() => onStart(org, true)}>
                  Start a draft for its sites
                </Button>
                <Button variant="outline" size="sm" touchSize="lg" onClick={() => onStart(org, false)}>
                  Start a draft for my {placeCount === 1 ? 'place' : `${placeCount} places`}
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" touchSize="lg" onClick={() => onStart(org, !placeCount)}>
                Start a draft for this organization
              </Button>
            )}
          </div>
          {choice && (
            <p className="text-xs text-muted-foreground">
              Its sites take the place of the {placeCount === 1 ? 'one' : placeCount} you chose. Text you wrote is kept.
            </p>
          )}
          <p role="status" className="text-xs empty:hidden">
            {message}
          </p>
        </div>
      )}

      {org.campuses.length > 0 && (
        <DisclosureCard title={`Locations (${org.campuses.length})`} defaultOpen>
          <Button
            variant="outline"
            size="xs"
            touchSize="sm"
            aria-expanded={showMap}
            onClick={() => setShowMap(!showMap)}
          >
            {showMap ? 'Hide map' : 'Show on a map'}
          </Button>
          {showMap && <SitesMap sites={org.campuses} />}
          <ol className="divide-y">
            {org.campuses.map((site, index) => {
              const type = site.type ?? inferLocationType(site.name, org.sector)
              return (
                <li key={`${site.name}-${index}`} className="flex items-start gap-2 py-2">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-semibold tabular-nums">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-words font-medium">{site.name}</span>
                      {type && <Badge size="xs">{type}</Badge>}
                    </div>
                    {site.acknowledges.length > 0 && (
                      <p className="leading-5 text-muted-foreground">{site.acknowledges.join(', ')}</p>
                    )}
                    {site.sourceUrl && (
                      <ExternalLink href={site.sourceUrl} aria-label={`${site.name} source`}>
                        {site.name} source
                      </ExternalLink>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </DisclosureCard>
      )}
    </section>
  )
}
