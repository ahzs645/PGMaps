import { useEffect, useMemo, useState, type RefObject } from 'react'
import type { MapRef } from '@/components/ui/map'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { LayerListItem, LayerSwatch } from '@/components/ui/layer-list-item'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { mapTooltipHtml, mapPopupHtml } from '@/components/ui/map-tooltip-card'
import { clock, type Site } from './weather'
import { closestFire, FIRE_URL, parseFires } from './wildfires'
import { useFeed } from './useFeed'
import { BcCredit } from './useReferences'

const color = '#ea580c'
const loadFires = async (r: Response) => ({ incidents: parseFires(await r.json()), fetched: Date.now() / 1000 })

function label(p: Record<string, unknown>) {
  return {
    title: String(p.INCIDENT_NAME || p.FIRE_NUMBER),
    subtitle: (p.FIRE_STATUS || 'Unknown status') + ' · BC Wildfire Service',
    footer: 'Reported point only',
  }
}

export function useWildfires(site: Site, map: RefObject<MapRef | null>) {
  const [show, setShow] = useState(false)
  const { data, failed, loading, refresh } = useFeed(show ? FIRE_URL : null, loadFires)
  useEffect(() => {
    if (!show) return
    const interval = window.setInterval(refresh, 15 * 60 * 1000)
    return () => clearInterval(interval)
  }, [show, refresh])
  const closest = useMemo(() => data && closestFire(data.incidents, site), [data, site])
  const layer = data && (
    <MapCircleLayer
      data={data.incidents}
      layerOrder={5}
      radius={7}
      color={color}
      strokeWidth={2}
      hoverHtml={(p) => mapTooltipHtml(label(p))}
      clickHtml={(p) => mapPopupHtml(label(p))}
    />
  )
  const sidebar = (
    <SidebarSection title="Wildfire activity" className="space-y-2">
      <LayerListItem
        title="BC Wildfire Service incidents"
        visible={show}
        onVisibleChange={(next) => {
          if (next) refresh()
          setShow(next)
        }}
        swatch={<LayerSwatch shape="point" color={color} />}
      />
      {loading && <InlineAlert loading>Loading reported fires…</InlineAlert>}
      {failed && (
        <InlineAlert tone="error">
          Fire reports unavailable.{' '}
          <button className="underline" onClick={refresh}>
            Retry
          </button>
        </InlineAlert>
      )}
      {data && (
        <>
          <p className="text-xs">
            Fetched {clock(data.fetched)} PT · {data.incidents.features.length} reports excluding fires marked out.
            Updates every 15 minutes.
          </p>
          {closest && (
            <button
              className="w-full rounded border p-2 text-left text-xs hover:bg-muted"
              onClick={() => map.current?.easeTo({ center: [closest.lng, closest.lat], zoom: 10 })}
            >
              Closest reported point · {closest.id} · {closest.status} · {closest.km.toFixed(1)} km
            </button>
          )}
          <BcCredit />
        </>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Stay away from fire operations. Reports can lag and points do not show fire extent or flight restrictions. Check
        the{' '}
        <a href="https://wildfiresituation.nrs.gov.bc.ca/map" target="_blank" rel="noreferrer" className="underline">
          BC wildfire map
        </a>{' '}
        and current NOTAMs.
      </p>
    </SidebarSection>
  )
  return { layer, sidebar }
}
