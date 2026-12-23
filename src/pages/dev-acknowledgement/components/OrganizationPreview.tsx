import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { useEffect, useState, type Ref } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { Map as PgMap, MapControls, MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { ExternalLink } from '@/components/ui/text-button'
import { buildFallbackAcknowledgement, buildRegionalAcknowledgement } from '@/lib/acknowledgement/engine'
import type { WordingMode } from '@/lib/acknowledgement/engine'
import { cn } from '@/lib/utils'
import { useCopyText } from '../hooks/useCopyText'
import { inferLocationType, organizations, type OrgCampus } from '../organizations'
import { framingLabels, sectorLabels, statementLabel } from '../organizations/labels'
import { LocalMapBoundary } from './LocalMapBoundary'
import { WordingOptionsControls, type AcknowledgementScope } from './WordingOptionsControls'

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

export type OrganizationDraftOptions = { wordingMode: WordingMode; scope: AcknowledgementScope; regionName: string }

const normalizeList = (value: string) =>
  value
    .toLowerCase()
    .replace(/\band\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/**
 * One organization: its own words and their source, the names it gives, its sites, and a recognition
 * draft. Mount with a key per organization so the wording starts from that organization.
 */
export function OrganizationPreview({
  orgId,
  headingRef,
  onUseDraft,
}: {
  orgId: string | null
  headingRef: Ref<HTMLHeadingElement>
  onUseDraft: (id: string, options: OrganizationDraftOptions) => void
}) {
  const org = organizations.find((item) => item.id === orgId) ?? null
  const [wordingMode, setWordingMode] = useState<WordingMode>('institutional')
  const [scope, setScope] = useState<AcknowledgementScope>(
    org?.framing === 'regional' || !org?.acknowledges.length ? 'regional' : 'specific',
  )
  const [regionName, setRegionName] = useState(org?.regionName ?? 'British Columbia')
  const { copy, message } = useCopyText()
  const [showMap, setShowMap] = useState(false)

  if (!org) return <EmptyHint className="py-16">Choose an organization to read its source wording.</EmptyHint>

  const speaker = { perspective: 'organization' as const, organizationName: org.name }
  const statement =
    scope === 'regional'
      ? buildRegionalAcknowledgement(wordingMode, { ...speaker, regionName })
      : buildFallbackAcknowledgement(wordingMode, org.acknowledges, speaker)
  // Some records' notes only repeat the names shown below.
  const note = org.note && normalizeList(org.note) !== normalizeList(org.acknowledges.join(' ')) ? org.note : null
  const missing = org.statementKind === 'not_found'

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
        <div className={cn(insetBox({ padding: 'lg', tone: 'muted' }), 'space-y-3')}>
          <h3 className="text-xs font-semibold">Recognition draft</h3>
          {!statement && (
            <InlineAlert tone="warning">This source lists no specific Nations. Choose Regional below.</InlineAlert>
          )}
          <p className="text-xs leading-5 text-muted-foreground">
            A list of names does not say whose territory a place is on, so this draft only recognizes them. Use the
            official wording for territory.
          </p>
          <textarea
            aria-label="Organization draft"
            readOnly
            value={statement}
            onFocus={(event) => event.currentTarget.select()}
            className={cn(FORM_INPUT_CLASS, 'min-h-32 w-full p-3 text-sm leading-6')}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              touchSize="lg"
              disabled={!statement}
              onClick={() => onUseDraft(org.id, { wordingMode, scope, regionName })}
            >
              Use this draft in builder
            </Button>
            <Button
              variant="outline"
              size="sm"
              touchSize="lg"
              disabled={!statement}
              onClick={() => void copy(statement)}
            >
              Copy organization draft
            </Button>
          </div>
          <p role="status" className="text-xs empty:hidden">
            {message}
          </p>
          <WordingOptionsControls
            wordingMode={wordingMode}
            onWordingModeChange={setWordingMode}
            scope={scope}
            onScopeChange={setScope}
            regionName={regionName}
            onRegionNameChange={setRegionName}
          />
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
