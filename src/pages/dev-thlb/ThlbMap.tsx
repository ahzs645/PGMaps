import { useEffect, useMemo, useRef, useState } from 'react'
import { openingView } from '@/lib/forestry/myDefaults/web'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { Map, MapScaleBar, useMap, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { keepsView } from '@/components/ui/map-carrier'
import { MapFillLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { albersBoxToLngLat, multiPolygonToLngLat } from '../dev-avast/projection'
import { bboxOf } from '../dev-avast/geometry'
import { summaryRecord } from './exports'
import type { AnalysisResult, BBox, PolygonInput } from './types'

function Camera({ box }: { box: BBox | null }) {
  const { map, isLoaded } = useMap()
  const framed = useRef(false)
  useEffect(() => {
    if (!map || !isLoaded || !box) return
    const [west, south, east, north] = albersBoxToLngLat(box)
    const opening = !framed.current
    framed.current = true
    const corners: GeoJSON.MultiPoint = {
      type: 'MultiPoint',
      coordinates: [
        [west, south],
        [east, north],
      ],
    }
    if (opening && keepsView(map, [corners])) return
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 55, maxZoom: 15, duration: 400 },
    )
  }, [map, isLoaded, box])
  return null
}

export function ThlbMap({
  result,
  preview,
  selected,
  onSelect,
  table,
}: {
  result: AnalysisResult | null
  preview: PolygonInput | null
  selected: string | null
  onSelect: (id: string | null) => void
  table: MapTableController
}) {
  const data = useMemo(() => {
    const areas: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: (result?.areas ?? (preview ? [preview] : [])).map((area, index) => ({
        type: 'Feature' as const,
        geometry: multiPolygonToLngLat(area.geometry),
        properties: { id: area.id, ...(result ? summaryRecord(result.rows[index]) : { Area_ID: area.id }) },
      })),
    }
    // Draw the union ledger: overlapping assessment areas never stack proxy fills.
    const pieces: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features:
        result?.combinedPieces.map((piece) => ({
          type: 'Feature' as const,
          geometry: multiPolygonToLngLat(piece.geometry),
          properties: { kind: piece.kind, factor: piece.factor },
        })) ?? [],
    }
    return { areas, pieces }
  }, [result, preview])
  const box = useMemo(() => {
    const areas = selected ? result?.areas.filter((area) => area.id === selected) : result?.areas
    return areas?.length ? bboxOf(areas.flatMap((area) => area.geometry)) : (preview?.bbox ?? null)
  }, [result, selected, preview])
  const [view] = useState(() => openingView({ center: [-123.4, 54.2], zoom: 6 }))
  return (
    <Map {...view} shared={{}} controls={WORKSPACE_MAP_CONTROLS} deferResize={table.deferResize}>
      <MapTableBridge table={table} />
      <Camera box={box} />
      <MapFillLayer
        data={data.pieces}
        fillColor={
          [
            'case',
            ['==', ['get', 'factor'], null],
            '#d97706',
            ['==', ['get', 'kind'], 'official'],
            '#15803d',
            '#7c3aed',
          ] as never
        }
        fillOpacity={0.65}
        lineWidth={0.25}
      />
      <MapFillLayer
        data={data.areas}
        fillColor="#e879f9"
        fillOpacity={0.08}
        lineColor="#d946ef"
        lineWidth={2}
        lineOpacity={1}
        selectedId={selected}
        idProperty="id"
        onFeatureClick={(id) => {
          if (result) onSelect(String(id) === selected ? null : String(id))
        }}
        hoverHtml={(p) =>
          mapTooltipHtml({
            title: String(p.Area_ID),
            rows: !result
              ? [['THLB', 'Not assessed']]
              : [
                  ['Known THLB', `${Number(p.Known_THLB_ha).toFixed(2)} ha`],
                  ['No source', `${Number(p.No_source_ha).toFixed(2)} ha`],
                ],
          })
        }
      />
      <MapScaleBar />
      <MapLegendPanel title="THLB source coverage" collapsible defaultCollapsed="mobile" width="fit">
        <LegendItem color="#15803d" label="Official TSR" />
        <LegendItem color="#7c3aed" label="Proxy estimate" />
        <LegendItem color="#d97706" label="Missing official factor" />
        <LegendItem color="#d946ef" label="Assessment outline; unfilled gaps are unknown" />
      </MapLegendPanel>
    </Map>
  )
}
