import { lazy, Suspense, useMemo, useState } from 'react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { StyledSelect } from '@/components/ui/form-field'
import { IMAGERY_CHOICES } from '@/components/ui/imagery-basemap'
import type { Basemap } from '../../../basemaps'
import { Section, SELECT } from '../../DisplayControls'
import type { Cloud } from '../../cloud'
import { SiteMap } from './SiteMap'
import { geographicSite, hasTerrain, publicPlot, sampledSurface, siteOf } from './site'

type Context = Basemap | 'terrain'

// Keep the map renderer and imagery metadata client out of the offline explorer.
const OnlineLocationMap = lazy(() => import('./OnlineLocationMap'))

function Inset({ cloud }: { cloud: Cloud }) {
  const site = useMemo(() => siteOf(cloud), [cloud])
  const [basemap, setBasemap] = useState<Context>('none')
  const terrain = basemap === 'terrain'
  const surface = useMemo(() => sampledSurface(cloud, terrain), [cloud, terrain])
  const geometry = useMemo(() => (publicPlot(cloud) ? geographicSite(site) : null), [cloud, site])
  const offline = <SiteMap site={site} surface={surface} />
  return (
    <Section
      title="Location"
      action={
        geometry ? (
          <StyledSelect
            aria-label="Location basemap"
            value={basemap}
            className={SELECT + ' max-w-[162px]'}
            onChange={(e) => setBasemap(e.target.value as Context)}
          >
            <option value="none">Offline grid</option>
            {hasTerrain(cloud) && <option value="terrain">Terrain · offline</option>}
            {IMAGERY_CHOICES.map(({ value, name }) => (
              <option value={value} key={value}>
                {name} · online
              </option>
            ))}
          </StyledSelect>
        ) : null
      }
    >
      {(basemap !== 'map' && basemap !== 'satellite') || !geometry ? (
        offline
      ) : (
        <ErrorBoundary
          fallback={
            <>
              {offline}
              <p role="status">Basemap unavailable. Showing the offline grid.</p>
            </>
          }
        >
          <Suspense
            fallback={
              <>
                {offline}
                <p role="status">Loading basemap…</p>
              </>
            }
          >
            <OnlineLocationMap geometry={geometry} site={site} basemap={basemap} offline={offline} cloud={cloud} />
          </Suspense>
        </ErrorBoundary>
      )}
      {terrain && (
        <p className="text-2xs text-muted-foreground">
          Estimated ground in 1 m cells (CGVD2013). Each cell averages return elevation minus height above ground. Empty
          cells have no returns.
        </p>
      )}
      {(cloud.local || cloud.id === 'local') && (
        <p className="text-2xs text-muted-foreground">Local file · Map coordinates stay on this device.</p>
      )}
    </Section>
  )
}

/** An online map is opt-in per plot. Never carry that preference to another dataset. */
export function LocationInset({ cloud }: { cloud: Cloud }) {
  return (
    <Inset
      key={JSON.stringify([cloud.id, cloud.source, cloud.detailTile, cloud.origin, publicPlot(cloud)])}
      cloud={cloud}
    />
  )
}
