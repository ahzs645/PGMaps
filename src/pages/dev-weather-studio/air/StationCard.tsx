import type { ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { Popup, type Map as MapLibreMap } from 'maplibre-gl'
import { KeyValueRows } from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { getAqhiPlusColor } from '@/maps/aqmap/lib/aqhiScale'
import { utc, type AirStation } from './stations'

const pm = (value: number | null) => (value === null ? 'No reading' : value.toFixed(1) + ' µg/m³')

export function StationMeasurements({ station: s }: { station: AirStation }) {
  return (
    <KeyValueRows
      className="tabular-nums"
      rows={[
        {
          label: 'PM2.5 · 1 h',
          value: (
            <>
              <span
                aria-hidden="true"
                className="mr-1.5 inline-block size-2 rounded-full"
                style={{ backgroundColor: getAqhiPlusColor(s.pm25) }}
              />
              {pm(s.pm25)}
            </>
          ),
        },
        { label: 'PM2.5 · 24 h', value: pm(s.pm25Day) },
        { label: 'Wind', value: s.speedKmh === null ? 'No reading' : s.speedKmh.toFixed(1) + ' km/h' },
        s.from !== null && s.speedKmh !== 0 && { label: 'Wind from', value: s.from + '°' },
      ]}
    />
  )
}

export function showStationCard(
  map: MapLibreMap,
  s: AirStation,
  snapshot: boolean,
  stale: boolean,
  onClose: () => void,
) {
  const source = snapshot ? 'Archived BC station' : stale ? 'Stale BC station' : 'BC station'
  return showAirCard(
    map,
    s,
    {
      eyebrow: (
        <span className={snapshot || stale ? 'text-amber-300' : ''}>
          {source} · {s.id}
        </span>
      ),
      subtitle: s.observed === null ? 'Observation time unknown' : 'Hour ending ' + utc(s.observed),
      children: (
        <>
          <StationMeasurements station={s} />
          <p className="text-[11px] text-muted-foreground">Provisional observation</p>
        </>
      ),
    },
    onClose,
  )
}

const openCards = new WeakMap<MapLibreMap, Popup>()

export function showAirCard(
  map: MapLibreMap,
  s: Pick<AirStation, 'name' | 'lat' | 'lng'>,
  details: Pick<ComponentProps<typeof MapPopupCard>, 'eyebrow' | 'subtitle' | 'children'>,
  onClose: () => void,
) {
  openCards.get(map)?.remove()
  const container = document.createElement('div')
  container.setAttribute('role', 'region')
  container.setAttribute('aria-label', `${s.name} station details`)
  container.setAttribute('aria-live', 'polite')
  const root = createRoot(container)
  const popup = new Popup({
    className: 'mapcn-popup z-20',
    offset: 13,
    closeButton: false,
    closeOnClick: false,
    focusAfterOpen: false,
    maxWidth: 'none',
  })
    .setLngLat([s.lng, s.lat])
    .setDOMContent(container)
    .addTo(map)
  openCards.set(map, popup)
  popup.on('close', onClose)
  const canvas = map.getCanvas()
  function closeCard() {
    const restoreFocus = container.contains(document.activeElement)
    popup.remove()
    if (restoreFocus && canvas.isConnected) canvas.focus({ preventScroll: true })
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    closeCard()
  }
  canvas.addEventListener('keydown', escape)
  container.addEventListener('keydown', escape)
  // The first render can change which side of the station has room for the card.
  const observer = new ResizeObserver(() => popup.setOffset(13))
  observer.observe(container)
  root.render(
    <MapPopupCard
      className="max-h-[max(120px,calc(50cqh-30px))] w-[min(260px,76cqw)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-[var(--ws-panel)] p-3 text-foreground shadow-xl"
      title={s.name}
      {...details}
      onClose={closeCard}
      closeLabel="Close station details"
    />,
  )
  return () => {
    if (openCards.get(map) === popup) openCards.delete(map)
    canvas.removeEventListener('keydown', escape)
    container.removeEventListener('keydown', escape)
    observer.disconnect()
    popup.off('close', onClose)
    popup.remove()
    queueMicrotask(() => root.unmount())
  }
}
