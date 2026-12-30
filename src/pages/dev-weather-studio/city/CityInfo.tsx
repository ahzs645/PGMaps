import { BookOpen, Database, MousePointer2 } from 'lucide-react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { MapLegendPanel, MapSteppedLegend } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { licence, SiteNotes, siteCredit } from './CitySettings'
import { MUNICIPAL_CREDIT, MUNICIPAL_LICENSE, MUNICIPAL_SOURCE } from './municipal'
import { CITY_SWAY_GAIN } from './quake'
import { WIND_SCALE, RAIN_SCALE, type CityFrame } from './scenario'
import type { CitySite } from './types'

export function CityLegend({ frame }: { frame: CityFrame }) {
  const mode = frame.scenario.mode
  const scale = mode === 'wind' ? WIND_SCALE : RAIN_SCALE
  if (!frame.showField && mode === 'rain') return null
  return (
    <MapLegendPanel
      className="ws-city-legend"
      title={
        mode === 'quake'
          ? 'Simulated S wave · Sway ×' + CITY_SWAY_GAIN
          : mode === 'wind'
            ? 'Street wind · km/h'
            : 'Surface water · mm'
      }
    >
      {mode === 'quake' ? (
        <p className="text-xs text-muted-foreground">
          {frame.showField ? 'Gold crest · Purple behind first arrival' : 'Gold crests show wave travel'}
        </p>
      ) : (
        <MapSteppedLegend
          showBandLabels={false}
          bands={scale.map(([n, color], i) => ({ label: n + (i === scale.length - 1 ? '+' : ''), color }))}
        />
      )}
    </MapLegendPanel>
  )
}

export function CityInfo({
  site,
  container,
  onClose,
}: {
  site?: CitySite
  container: HTMLElement | null
  onClose: () => void
}) {
  return (
    <DialogShell title="City scenarios and sources" portalContainer={container} onClose={onClose}>
      <div className="ws-help">
        <h2>
          <MousePointer2 /> Explore the scene
        </h2>
        <p>
          Drag or use the arrow keys to turn. Right-drag or press Shift and an arrow key to pan. Zoom in with the wheel,
          pinch or + for smaller steps. Press − to zoom out and Home to reset. In the 2D plan, zoom in first, then use
          the arrows to pan.
        </p>
        <p>
          Select a roof or street, or press Enter to inspect the centre. Press Enter again to hear an updated reading.
          Escape clears the reading or exits presentation.
        </p>
        <p>
          Use Location for another neighbourhood. Day and night change the lighting. The clock controls the simulation
          independently of weather and earthquake reports.
        </p>
        <h2>
          <BookOpen /> How to read the models
        </h2>
        <p>
          The 1 km square has 128 × 128 cells. Small buildings can cover an entire cell. The terrain model cannot
          resolve kerbs or drainage systems. Windows and lighting are drawn for orientation.
        </p>
        <p>
          <b>Wind.</b> Steady horizontal flow moves around solid building cells without turbulence or changes in height.
          The coloured trails use a local speed multiplier capped at 3×. Wind comes from the indicated compass
          direction.
        </p>
        <p>
          <b>Rain.</b> A uniform hour of rain sheds from roofs. Water moves downhill and collects in low cells. The grid
          drains at the boundary and into mapped water. Sealed courtyards can produce unrealistic depths. Use for
          illustration only.
        </p>
        <p>
          <b>Quake.</b> A synthetic S wave crosses the site. Excitation lasts 12 seconds. Each building part uses one
          oscillator with 5% damping and a period based on its height. The scene exaggerates motion and cannot predict
          damage.
        </p>
        <h2>
          <Database /> Site data
        </h2>
        {site && (
          <>
            <p>
              <strong>{site.location.name}</strong> · {siteCredit(site)}
            </p>
            <SiteNotes site={site} />
            {site.features.credit.includes('City of Prince George') && (
              <p>
                <ExternalLink href={MUNICIPAL_SOURCE}>City building outlines</ExternalLink>
                {' · '}
                <ExternalLink href={MUNICIPAL_LICENSE}>{MUNICIPAL_CREDIT}</ExternalLink>
              </p>
            )}
          </>
        )}
        <p>
          <ExternalLink href="https://www.openstreetmap.org/copyright">
            © OpenStreetMap contributors · ODbL
          </ExternalLink>
          {' · '}
          <ExternalLink href="https://openmaptiles.org/">OpenMapTiles</ExternalLink>
          {' · '}
          <ExternalLink href="https://openfreemap.org/">OpenFreeMap</ExternalLink>
        </p>
        <p>
          <ExternalLink href="https://registry.opendata.aws/terrain-tiles/">Mapzen Terrain Tiles on AWS</ExternalLink>
          {' · '}
          <ExternalLink href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">
            Regional terrain credits
          </ExternalLink>
        </p>
        <p>
          Canada terrain data contains information licensed under the{' '}
          <ExternalLink href="https://open.canada.ca/en/open-government-licence-canada">
            Open Government Licence – Canada
          </ExternalLink>
          .
        </p>
        {!site && <ExternalLink href={licence}>Bundled data & licences</ExternalLink>}
      </div>
    </DialogShell>
  )
}
