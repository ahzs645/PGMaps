import { MapPin, Route } from 'lucide-react'
import { distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { Button } from '@/components/ui/button'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { formatArea, formatLength, formatMeasure } from '@/lib/format'
import { panelToggle } from './panels'
import { SitePanel } from './site'
import type { StreetProfile } from './street/profile'
import type { LngLat, StartDraw, Study, UrbanScenario } from './types'

interface AreaProps {
  study: Study
  onSite: (site: GeoJSON.Polygon) => void
  onDraw: StartDraw
  onFit: () => void
  onMapCenter: () => LngLat
  onExample: (preset: 'campus' | 'civic' | 'empty') => void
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
      <div className="space-y-2 border-t pt-3">
        <h3 className="text-xs font-medium">Start a new inventory</h3>
        <div className="grid grid-cols-3 gap-1.5">
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('campus')}>
            UNBC roofs
          </Button>
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('civic')}>
            Civic sites
          </Button>
          <Button size="sm" variant="outline" className="px-1" onClick={() => onExample('empty')}>
            Blank site
          </Button>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          These replace both building inventories and clear the street location. Blank keeps the current boundary. Use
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
  onClear,
}: {
  baseline: boolean
  street: StreetProfile
  scenario: UrbanScenario
  onStreet: () => void
  onDraw: () => void
  onClear: () => void
}) {
  const { width, remaining } = layoutStreetBands(street.bands, street.width)
  return (
    <CollapsibleSection
      icon={Route}
      label="Street on plan"
      toggleProps={panelToggle('corridor')}
      summary={scenario.corridor ? street.name : 'Place a profile'}
      summaryWhenCollapsedOnly
      contentClassName="space-y-2 px-3 pb-3 text-xs"
    >
      <p className="break-words font-medium">
        {street.name} · {formatMeasure(width, 'm', { maximumFractionDigits: 2 })} occupied
      </p>
      <p className="leading-5 text-muted-foreground">
        Choose two points to set the centreline. The plan uses the profile widths along the full segment. Utilities and
        individual blocks stay in Street design.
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
        <Button size="sm" onClick={onDraw} disabled={!street.bands.length}>
          <MapPin />
          {scenario.corridor ? 'Move street' : 'Place on site'}
        </Button>
      </div>
      {scenario.corridor && (
        <div className="flex items-center justify-between">
          <span>{formatLength(distanceKm(...scenario.corridor) * 1000)} long</span>
          {!baseline && (
            <TextButton tone="danger" onClick={onClear}>
              Remove from plan
            </TextButton>
          )}
        </div>
      )}
    </CollapsibleSection>
  )
}
