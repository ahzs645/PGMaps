import { useState } from 'react'
import { MapPin, Route } from 'lucide-react'
import { boundsCenter, distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { layoutStreetBands, streetBandPolygons } from '@pgmaps/geo-toolkit/planning'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { formatArea, formatLength, formatMeasure } from '@/lib/format'
import { diagramForPoint } from '../dev-corridor/shell/handoff'
import { panelToggle } from './panels'
import { SitePanel } from './site'
import { MAX_FIXED_STREETS } from './validation'
import { applyStreetProfile } from './street/placements'
import type { StreetProfile } from './street/profile'
import type { StudioExample } from './useStudio'
import type { LngLat, StartDraw, Study, UrbanScenario } from './types'

interface AreaProps {
  study: Study
  onSite: (site: GeoJSON.Polygon) => void
  onDraw: StartDraw
  onFit: () => void
  onMapCenter: () => LngLat
  onExample: (preset: StudioExample) => void
}
/** The circle round the study boundary, for a page that works by centre and radius. */
export function siteDiagramLink({ site, bounds: [west, south, east, north] }: Study) {
  const radius = (distanceKm([west, south], [east, north]) * 1000) / 2
  return diagramForPoint(boundsCenter(site)!, 'Urban studio site', radius)
}

export function StudyArea({ onExample, ...site }: AreaProps) {
  return (
    <CollapsibleSection
      icon={MapPin}
      label="Study area"
      toggleProps={panelToggle('study')}
      summary={formatArea(site.study.areaM2)}
      summaryWhenCollapsedOnly
      contentClassName="space-y-3 px-3 pb-3"
    >
      <SitePanel {...site} />
      <div className="space-y-1 border-t pt-3">
        <ExternalLink href={siteDiagramLink(site.study)}>Open in Site diagram</ExternalLink>
        <p className="text-xs leading-5 text-muted-foreground">
          Opens this area on the City’s buildings, with sun paths, wind and presentation boards. Your own buildings and
          streets stay in this project.
        </p>
      </div>
      <div className="space-y-2 border-t pt-3">
        <h3 className="text-xs font-medium">Start a new inventory</h3>
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('campus')}>
            UNBC roofs
          </Button>
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('downtown')}>
            Downtown
          </Button>
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('civic')}>
            Civic sites
          </Button>
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('empty')}>
            Blank site
          </Button>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          These replace both building inventories and clear all placed streets. Blank keeps the current boundary. Use
          Undo to go back.
        </p>
      </div>
    </CollapsibleSection>
  )
}

export function CorridorPanel({
  baseline,
  street,
  scenario,
  onStreet,
  onDraw,
  onCommit,
  onFit,
  onCopy,
}: {
  baseline: boolean
  street: StreetProfile
  scenario: UrbanScenario
  onStreet: () => void
  onDraw: (index?: number) => void
  onCommit: (scenario: UrbanScenario) => boolean
  onFit: (geometry: GeoJSON.Polygon) => void
  onCopy: (profile: StreetProfile) => void
}) {
  const [selection, setSelection] = useState(0)
  const [fit, setFit] = useState(true)
  const { corridor, fixedStreets: fixed = [] } = scenario
  const index = Math.min(selection, fixed.length - 1)
  const current = fixed[index]
  const one = current && applyStreetProfile(fixed, street, index, fit)
  const all = fixed.length > 1 && applyStreetProfile(fixed, street, 'all', fit)
  function pin() {
    if (!corridor) return
    if (onCommit({ ...scenario, corridor: null, fixedStreets: [...fixed, { corridor, profile: street }] }))
      setSelection(fixed.length)
  }
  const { width, remaining } = layoutStreetBands(street.bands, street.width)
  return (
    <CollapsibleSection
      icon={Route}
      label="Street on plan"
      toggleProps={panelToggle('corridor')}
      summary={fixed.length ? fixed.length + ' pinned' : corridor ? street.name : 'Place a profile'}
      summaryWhenCollapsedOnly
      contentClassName="space-y-2 px-3 pb-3 text-xs"
    >
      <p className="break-words font-medium">
        {street.name} · {formatMeasure(width, 'm', { maximumFractionDigits: 2 })} occupied
      </p>
      <p className="leading-5 text-muted-foreground">
        Place a centreline with two points. The live street follows edits in Street design. Pin it to keep this layout
        and place another. Utilities and blocks appear only in Street design.
      </p>
      {remaining !== 0 && (
        <InlineAlert tone="warning">
          {formatMeasure(Math.abs(remaining), 'm', { maximumFractionDigits: 2 })}{' '}
          {remaining < 0 ? 'over the right-of-way.' : 'of unallocated width.'}
        </InlineAlert>
      )}
      {baseline && (
        <InlineAlert>Street placement switches to the proposal. The existing site stays unchanged.</InlineAlert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onStreet}>
          <Route />
          Edit profile
        </Button>
        <Button size="sm" onClick={() => onDraw()} disabled={!street.bands.length}>
          <MapPin />
          {scenario.corridor ? 'Move street' : 'Place on site'}
        </Button>
      </div>
      {corridor && !baseline && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Live · {formatLength(distanceKm(...corridor) * 1000)}</span>
          <TextButton onClick={pin} disabled={!street.bands.length || fixed.length >= MAX_FIXED_STREETS}>
            Pin street
          </TextButton>
          <TextButton tone="danger" onClick={() => onCommit({ ...scenario, corridor: null })}>
            Remove from plan
          </TextButton>
        </div>
      )}
      {current && !baseline && (
        <div className="space-y-2 border-t pt-3">
          <SelectField
            label={`Pinned street (${fixed.length}/${MAX_FIXED_STREETS})`}
            value={index}
            onChange={(event) => setSelection(Number(event.target.value))}
          >
            {fixed.map(({ profile, corridor }, i) => (
              <option key={i} value={i}>
                {i + 1} · {profile.name} · {formatLength(distanceKm(...corridor) * 1000)}
              </option>
            ))}
          </SelectField>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <TextButton
              onClick={() => onFit(streetBandPolygons(...current.corridor, [{ width: current.profile.width }])[0])}
            >
              Locate
            </TextButton>
            <TextButton onClick={() => onDraw(index)}>Move</TextButton>
            <TextButton onClick={() => onCopy(current.profile)}>Copy to editor</TextButton>
            <TextButton
              tone="danger"
              onClick={() => onCommit({ ...scenario, fixedStreets: fixed.filter((_, i) => i !== index) })}
            >
              Unpin and remove
            </TextButton>
          </div>
          <ToggleRow label="Fit each right-of-way" active={fit} onClick={() => setFit(!fit)} />
          <p className="leading-5 text-muted-foreground">
            {fit
              ? `Selected width ${formatMeasure(current.profile.width, 'm')}. Fit respects locked zones.`
              : 'Use the exact widths from the editor.'}{' '}
            Applying the live design keeps street names and locations.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!one}
              onClick={() => one && onCommit({ ...scenario, fixedStreets: one })}
            >
              Apply to selected
            </Button>
            {fixed.length > 1 && (
              <Button
                size="sm"
                variant="outline"
                disabled={!all}
                onClick={() => all && onCommit({ ...scenario, fixedStreets: all })}
              >
                Apply to all pinned
              </Button>
            )}
          </div>
          {!street.bands.length ? (
            <InlineAlert>Add a zone in Street design before applying a profile.</InlineAlert>
          ) : (
            (!one || (fixed.length > 1 && !all)) && (
              <InlineAlert tone="warning">
                {!one ? 'This profile cannot fit the selected street.' : 'This profile cannot fit every pinned street.'}{' '}
                Adjust locked zones or turn off fitting.
              </InlineAlert>
            )
          )}
        </div>
      )}
    </CollapsibleSection>
  )
}
