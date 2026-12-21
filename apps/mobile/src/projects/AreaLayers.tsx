import { useMemo } from 'react'
import { Alert } from 'react-native'
import { GeoJSONSource, Images, Layer, type FilterSpecification } from '@maplibre/maplibre-react-native'
import { encode } from 'fast-png'
import { fromByteArray } from 'base64-js'
import { densityColourExpression, groundCollection, outsideMask, pieceRows } from '@/maps/project-areas/focusShapes'
import {
  FOCUS_FLOWN_COLOUR,
  FOCUS_FLOWN_TINT,
  FOCUS_GAP_COLOUR,
  FOCUS_UNLISTED_HATCH,
} from '@/maps/project-areas/focusLegendModel'
import { yearColorExpression } from '@/lib/lidar/bcLidarIndex'
import { above } from '../maps/layerOrder'
import type { AreaFocus } from './useAreaFrame'

// MapLibre Native accepts a sprite id for a repeating fill, not canvas pixels.
export const hatchName = (hex: string) => 'area-hatch-' + hex.slice(1)
function sprite(hex: string) {
  const size = 8
  const data = new Uint8Array(size * size * 4)
  const color = Number.parseInt(hex.slice(1), 16)
  for (let i = 0; i < size * size; i++) {
    const stripe = ((i % size) + Math.floor(i / size)) % size
    if (stripe > 2) continue
    data.set(stripe === 1 ? [color >> 16, color >> 8, color, 255] : [30, 41, 59, 125], i * 4)
  }
  return 'data:image/png;base64,' + fromByteArray(encode({ width: size, height: size, data, channels: 4, depth: 8 }))
}
export function AreaHatches({ color }: { color?: string }) {
  const images = useMemo(
    () =>
      Object.fromEntries(
        [...new Set([FOCUS_FLOWN_COLOUR, FOCUS_UNLISTED_HATCH, ...(color ? [color] : [])])].map((hex) => [
          hatchName(hex),
          sprite(hex),
        ]),
      ),
    [color],
  )
  return <Images images={images} />
}

const kind = (value: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], value]
const piece = kind('piece')
const tile = kind('tile')
const sortKey = { 'fill-sort-key': ['to-number', ['get', 'year'], 0] as ['to-number', ['get', string], number] }
const beforeId = above.reference

/** The interactive source ends at the selected area. The mask and full
 * tiles extend outside it, so must not intercept taps on neighbouring areas. */
export function AreaLayers({ focus, interactive }: { focus: AreaFocus; interactive: boolean }) {
  const { shape, tiles, state } = focus.answer
  const ground = state.ground
  const pieces = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: ground
        ? groundCollection(ground).features.map((f) => ({ ...f, properties: { ...f.properties, kind: 'piece' } }))
        : shape
          ? [{ type: 'Feature', geometry: shape, properties: { kind: 'outline' } }]
          : [],
    }),
    [shape, ground],
  )
  const overlay = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: shape
        ? [
            { type: 'Feature', geometry: shape, properties: { kind: 'outline' } },
            { ...outsideMask(shape), properties: { kind: 'mask' } },
            ...(tiles?.features.map(({ geometry, properties: p }) => ({
              type: 'Feature' as const,
              geometry,
              properties: { kind: 'tile', year: Number(p?.year), density: p?.density },
            })) ?? []),
          ]
        : [],
    }),
    [shape, tiles],
  )
  const flights = focus.view === 'flights'
  function inspect(hits: GeoJSON.Feature[]) {
    const id = hits.find((f) => f.properties?.kind === 'piece')?.properties?.id
    const selected = ground?.pieces[Number(id)]
    if (selected)
      Alert.alert(
        focus.row.name,
        pieceRows(selected)
          .map((pair) => pair.join(' · '))
          .join('\n'),
      )
  }
  const gap: FilterSpecification = ground ? ['all', piece, ['==', ['get', 'state'], 'none']] : kind('outline')
  return (
    <>
      <GeoJSONSource
        id="area-focus"
        data={pieces}
        tolerance={0}
        onPress={interactive && ground ? (e) => inspect(e.nativeEvent.features) : undefined}
      >
        <Layer
          id="area-gap"
          type="fill"
          beforeId={beforeId}
          filter={gap}
          paint={{ 'fill-color': FOCUS_GAP_COLOUR, 'fill-opacity': tiles ? 0.55 : 0 }}
        />
        <Layer
          id="area-flown"
          type="fill"
          beforeId={beforeId}
          filter={['all', piece, ['!=', ['get', 'state'], 'none']]}
          paint={{
            'fill-color': flights ? yearColorExpression('flight') : FOCUS_FLOWN_COLOUR,
            'fill-opacity': flights ? 0.92 : ['case', ['==', ['get', 'state'], 'flown'], FOCUS_FLOWN_TINT, 0],
          }}
        />
        <Layer
          id="area-unlisted"
          type="fill"
          beforeId={beforeId}
          filter={['all', piece, flights ? ['==', ['get', 'unlisted'], true] : ['==', ['get', 'state'], 'flown']]}
          paint={{ 'fill-pattern': hatchName(flights ? FOCUS_UNLISTED_HATCH : FOCUS_FLOWN_COLOUR) }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="area-focus-overlay" data={overlay} tolerance={0}>
        <Layer
          id="area-listed"
          type="fill"
          beforeId={beforeId}
          filter={tile}
          layout={{ ...sortKey, visibility: flights ? 'none' : 'visible' }}
          paint={{
            'fill-color': focus.view === 'density' ? densityColourExpression : yearColorExpression('year'),
            'fill-opacity': 0.92,
          }}
        />
        <Layer
          id="area-tile-edge"
          type="line"
          beforeId={beforeId}
          filter={tile}
          layout={{ visibility: flights ? 'none' : 'visible' }}
          paint={{ 'line-color': '#0f172a', 'line-width': 0.4, 'line-opacity': 0.35 }}
        />
        <Layer
          id="area-outside"
          type="fill"
          beforeId={beforeId}
          filter={kind('mask')}
          paint={{ 'fill-color': '#0f172a', 'fill-opacity': 0.45 }}
        />
        <Layer
          id="area-outline"
          type="line"
          beforeId={beforeId}
          filter={kind('outline')}
          paint={{ 'line-color': '#0f172a', 'line-width': 2, 'line-opacity': 0.9 }}
        />
      </GeoJSONSource>
    </>
  )
}
