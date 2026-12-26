import { useState, useMemo, useEffect, memo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import type { Place } from '@/lib/mapApps/places'
import { amendmentsStyle, parcelOverlapStyle } from '@/maps/bcassessment/bylaws/amendmentStyle'
import { readAssessmentLink } from '@/lib/mapApps/mapLinks'
import { above } from './layerOrder'
import { useMapLink, type MapLink } from './mapLink'

type ReviewLayer = { place: Place; label: string; id?: string; geometry: GeoJSON.Geometry }
export function useParcelLayers(active: boolean, rows: Place[], selected?: Place, link?: MapLink) {
  const [inventory, loaded] = useState<typeof import('@/maps/bcassessment/bylaws/amendmentMap') | null>()
  const [shown, toggle] = useState(false)
  const [year, choose] = useState('all')
  const [addresses, include] = useState(false)
  const [review, display] = useState<ReviewLayer>()
  useMapLink(link, 'assessment', (params) => {
    const next = readAssessmentLink(params)
    toggle(next.amendments)
    choose(next.amendmentYear)
    include(next.amendmentAddresses)
  })
  if (review && (!active || selected !== review.place)) display(undefined)
  useEffect(() => {
    if (!active || !shown || inventory !== undefined) return
    let stopped = false
    void import('@/maps/bcassessment/bylaws/amendmentMap').then(
      (m) => {
        if (!stopped) loaded(m)
      },
      () => {
        if (!stopped) loaded(null)
      },
    )
    return () => {
      stopped = true
    }
  }, [active, shown, inventory])
  const highlighted = useMemo(() => {
    if (!active || !shown || !inventory) return
    const { amendmentMap, AMENDMENT_YEARS } = inventory
    const data = amendmentMap(year, addresses, rows, (p) => ({
      id: p.facts?.assessmentId,
      pid: p.facts?.pid,
      geometry: p.geometry,
    }))
    return { years: AMENDMENT_YEARS, count: data.features.length, wire: JSON.stringify(data) }
  }, [active, shown, year, addresses, rows, inventory])
  const overlay = useMemo(() => {
    if (!active || (!highlighted && !review)) return
    return {
      amendments: highlighted?.wire,
      review: review ? JSON.stringify({ type: 'Feature', properties: {}, geometry: review.geometry }) : undefined,
    }
  }, [active, highlighted, review])
  if (!active) return
  return {
    shown,
    toggle,
    year,
    choose,
    addresses,
    include,
    highlighted,
    failed: inventory === null,
    retry: () => loaded(undefined),
    review,
    display,
    overlay,
    link(params: URLSearchParams, place?: Place) {
      if (shown) params.set('amendments', '1')
      if (addresses) params.set('amendmentAddresses', '1')
      if (year !== 'all') params.set('amendmentYear', year)
      if (review?.id && place === review.place) params.set('parcelOverlay', review.id)
    },
  }
}
export type ParcelLayersState = NonNullable<ReturnType<typeof useParcelLayers>>
export const ParcelLayers = memo(function ParcelLayers({
  overlay,
}: {
  overlay: NonNullable<ParcelLayersState['overlay']>
}) {
  return (
    <>
      {overlay.amendments ? (
        <GeoJSONSource id="assessment-amendments" data={overlay.amendments}>
          <Layer
            type="fill"
            id="assessment-amendment-fill"
            beforeId={above.reference}
            paint={{ 'fill-color': amendmentsStyle.fillColor, 'fill-opacity': amendmentsStyle.fillOpacity }}
          />
          <Layer
            type="line"
            id="assessment-amendment-border"
            beforeId={above.reference}
            paint={{ 'line-color': amendmentsStyle.lineColor, 'line-width': amendmentsStyle.lineWidth }}
          />
        </GeoJSONSource>
      ) : null}
      {overlay.review ? (
        <GeoJSONSource id="assessment-review" data={overlay.review}>
          <Layer
            type="fill"
            id="assessment-review-fill"
            beforeId={above.points}
            paint={{ 'fill-color': parcelOverlapStyle.fillColor, 'fill-opacity': parcelOverlapStyle.fillOpacity }}
          />
          <Layer
            type="line"
            id="assessment-review-border"
            beforeId={above.points}
            paint={{ 'line-color': parcelOverlapStyle.lineColor, 'line-width': parcelOverlapStyle.lineWidth }}
          />
        </GeoJSONSource>
      ) : null}
    </>
  )
})
