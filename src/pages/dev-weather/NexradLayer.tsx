/**
 * A NEXRAD site's scan on the map: the worker's grid of codes coloured through a 256-colour lookup
 * (a table for measured values, fixed colours for the hydrometeor classes), drawn as one image. The
 * picture on show stays until the next is coloured, so a change of time, site or product never
 * blanks it; a change of colour table recolours the codes already decoded.
 */
import { useEffect, useMemo, useState } from 'react'
import {
  colourCodes,
  defaultRadarTable,
  hydrometeorColours,
  tableCodeColours,
  type ColourTable,
  type Level3Kind,
} from '@pgmaps/geo-toolkit/radar'
import { LegendItem, MapGradientLegendItem } from '@/components/ui/map-panels'
import { MapImageLayer } from '@/components/ui/map-layers'
import { sampleColourTable } from '@/lib/weather/colourTable'
import { NEXRAD_CREDIT, NEXRAD_KINDS, type NexradKind } from '@/lib/weather/nexrad'
import type { DecodedScan } from './nexradScan'

/** The range each product's legend spans, and its ticks. */
const LEGEND_RANGE: Record<Exclude<NexradKind, 'hydrometeor'>, { from: number; to: number; ticks: number[] }> = {
  reflectivity: { from: 5, to: 75, ticks: [5, 20, 35, 50, 65, 75] },
  velocity: { from: -40, to: 40, ticks: [-40, -20, 0, 20, 40] },
  zdr: { from: -2, to: 8, ticks: [-2, 0, 2, 4, 6, 8] },
  cc: { from: 0.2, to: 1.05, ticks: [0.2, 0.5, 0.8, 0.95, 1.05] },
}

const UNITS: Record<Exclude<NexradKind, 'hydrometeor'>, string> = {
  reflectivity: 'dBZ',
  velocity: 'm/s, toward the radar negative',
  zdr: 'dB',
  cc: 'ρhv, no unit',
}

/** The table a product is coloured with: the page's radar table for reflectivity when one is chosen. */
export function nexradTable(kind: Level3Kind, pageTable: ColourTable | null): ColourTable | null {
  if (kind === 'hydrometeor') return null
  if (kind === 'reflectivity' && pageTable) return pageTable
  return defaultRadarTable(kind)
}

const HYDROMETEOR = hydrometeorColours()

type Picture = { key: string; image: ImageBitmap; corners: DecodedScan['corners'] }

export function NexradLayer({
  scan,
  pageTable,
  beforeId,
}: {
  scan: (DecodedScan & { key: string }) | null
  pageTable: ColourTable | null
  beforeId?: string
}) {
  const lut = useMemo(() => {
    if (!scan) return null
    const table = nexradTable(scan.kind, pageTable)
    return table ? tableCodeColours(scan.scale, table) : HYDROMETEOR.lut
  }, [pageTable, scan])

  const [picture, setPicture] = useState<Picture | null>(null)
  useEffect(() => {
    if (!scan || !lut) return
    let current = true
    const rgba = colourCodes(scan.codes, lut)
    createImageBitmap(new ImageData(rgba, scan.size, scan.size))
      .then((image) => {
        if (!current) {
          image.close()
          return
        }
        setPicture((previous) => {
          // The map has the new pixels once the layer renders them; the old bitmap is not read again.
          if (previous) queueMicrotask(() => previous.image.close())
          return { key: scan.key, image, corners: scan.corners }
        })
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [lut, scan])

  if (!scan || !picture) return null
  return (
    <MapImageLayer
      id="weather-nexrad"
      image={picture.image}
      coordinates={picture.corners}
      opacity={0.85}
      resampling="nearest"
      attribution={NEXRAD_CREDIT}
      beforeId={beforeId}
    />
  )
}

const rgbCss = ([r, g, b]: readonly number[]) => `rgb(${r}, ${g}, ${b})`

export function NexradLegend({
  kind,
  pageTable,
  site,
}: {
  kind: NexradKind
  pageTable: ColourTable | null
  site: string
}) {
  const label = NEXRAD_KINDS.find((entry) => entry.kind === kind)?.label ?? kind
  const table = nexradTable(kind, pageTable)
  if (kind === 'hydrometeor' || !table)
    return (
      <div className="space-y-1">
        <div className="text-xs font-medium">
          {site}: {label}
        </div>
        {HYDROMETEOR.legend.map((entry) => (
          <LegendItem key={entry.label} color={rgbCss(entry.colour)} label={entry.label} swatchShape="square" />
        ))}
      </div>
    )
  const range = LEGEND_RANGE[kind]
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium">
        {site}: {label}
      </div>
      <MapGradientLegendItem
        colors={sampleColourTable(table, range.from, range.to, 48)}
        ticks={range.ticks.map(String)}
      />
      <div className="text-2xs text-muted-foreground">
        {UNITS[kind]}
        {kind === 'reflectivity' && pageTable ? ', in the radar’s colour table' : ''}
      </div>
    </div>
  )
}
