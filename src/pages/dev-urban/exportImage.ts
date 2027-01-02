import type { MapRef } from '@/components/ui/map'
import { scaleBarFor } from '@/components/ui/map-scale'
import { downloadBlob } from '@/lib/download'
import { formatArea } from '@/lib/format'
import { captureMapImage, type CapturedMapImage } from '@/lib/mapImageCapture'
import type { StudioProject } from './project'
import { inventoryNote } from './study'
import { buildingLegendValue, CITY_TREES_LAYER, styledBuildings } from './style'
import type { Study } from './types'
import { urbanViews, type UrbanView } from './views'

function buildingKey(project: StudioProject, study: Study, baseline: boolean) {
  const { legend } = styledBuildings(study, project.scenario, baseline, project.colorMode)
  if (legend.type === 'categories') return legend
  const { bins, title, unit, missing } = legend.scale
  const value = (v: number) => buildingLegendValue(v, title)
  const items = bins.map(({ min, max, includesMax, color }) => ({
    color,
    label: min === max ? value(min) : `${value(min)} ≤ x ${includesMax ? '≤' : '<'} ${value(max)}`,
  }))
  if (legend.missing) items.push(missing)
  return { title: unit ? `${title} (${unit})` : title, items }
}

function orientation(ctx: CanvasRenderingContext2D, image: CapturedMapImage, width: number) {
  ctx.save()
  ctx.translate(width - 39, 36)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#163249'
  ctx.font = 'bold 11px system-ui'
  ctx.fillText('N', 19 * Math.sin(image.northAngle), -19 * Math.cos(image.northAngle))
  ctx.rotate(image.northAngle)
  ctx.beginPath()
  ctx.moveTo(0, -11)
  ctx.lineTo(6, 11)
  ctx.lineTo(0, 7)
  ctx.lineTo(-6, 11)
  ctx.fill()
  ctx.restore()
  // Like the portal export, avoid a misleading scale at steep pitches.
  const bar = image.pitch <= 60 && scaleBarFor(image.metersPerCssPixel * (image.cssWidth / width), 90)
  if (bar) {
    const x = width - 167
    ctx.fillStyle = '#163249'
    ctx.font = '11px system-ui'
    ctx.fillText(image.pitch ? `${bar.label} at centre` : bar.label, x, 24)
    ctx.fillRect(x, 44, bar.pixels, 2)
    ctx.fillRect(x, 39, 2, 6)
    ctx.fillRect(x + bar.pixels - 2, 39, 2, 6)
  }
}

/**
 * Keep the captured map at its original pixel size. HTML controls, markers,
 * side panels and separate charts are outside the rendered WebGL canvas.
 */
export async function downloadStudioImage(
  map: MapRef,
  project: StudioProject,
  study: Study,
  baseline: boolean,
  view: UrbanView,
  terrainNote?: string,
  assertCurrent?: () => void,
): Promise<void> {
  const image = await captureMapImage(map)
  // The project can change while the map settles or while the browser encodes the PNG.
  assertCurrent?.()
  const centre = map.getCenter()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('This browser cannot compose a map image.')
  const width = Math.max(320, image.cssWidth)
  const ratio = image.canvas.width / width
  const rows: { text: string; font: string; x: number; y: number; swatch?: string }[] = []
  const margin = 16
  let y = margin

  // Measure before sizing the output so narrow maps still carry all credits.
  const paragraph = (text: string, size = 12, bold = false, right = margin, swatch?: string) => {
    const font = `${bold ? 'bold ' : ''}${size}px system-ui`
    const x = swatch ? margin + 16 : margin
    const room = width - right - x
    ctx.font = font
    let line = ''
    const flush = () => {
      rows.push({ text: line, font, x, y, swatch })
      swatch = undefined
      y += size + 6
      line = ''
    }
    for (const word of text.trim().split(/\s+/)) {
      if (line && ctx.measureText(`${line} ${word}`).width > room) flush()
      if (ctx.measureText(word).width <= room) line += line ? ` ${word}` : word
      else {
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > room) flush()
          line += char
        }
      }
    }
    if (line) flush()
  }

  const scenario = baseline ? 'Existing' : 'Proposed'
  const label = urbanViews.find(({ value }) => value === view)!.label
  paragraph(project.name.trim() || 'Urban studio', 18, true, 179)
  paragraph(`${label} · ${scenario} · ${formatArea(study.areaM2)} study area`, 13, true, 179)
  y = Math.max(y + 4, 68)
  const buildings = baseline ? study.baseline : study.proposed
  if (
    view !== 'landform' &&
    buildings.length &&
    map
      .queryRenderedFeatures({
        filter: ['==', ['get', 'studioLayer'], 'building'],
      })
      .some(({ layer }) => layer.type === 'fill' || layer.type === 'fill-extrusion')
  ) {
    const key = buildingKey(project, study, baseline)
    paragraph(`Buildings · ${key.title} · ${buildings.length} in study area`, 12, true)
    const font = '12px system-ui'
    ctx.font = font
    let x = margin
    for (const { color, label } of key.items) {
      const size = ctx.measureText(label).width + 16
      if (x > margin && x + size > width - margin) {
        y += 19
        x = margin
      }
      if (size > width - margin * 2) {
        paragraph(label, 12, false, margin, color)
        continue
      }
      rows.push({ text: label, font, x: x + 16, y, swatch: color })
      x += size + margin
    }
    y += x > margin ? 23 : 5
    if (project.scenario.baseline.length) paragraph(inventoryNote(project.scenario))
    if (buildings.some(({ heightM, floors }) => (heightM === null) !== (floors === null)))
      paragraph(`Height and floor estimates use ${study.floorHeightM} m per floor.`)
  }
  if (map.getLayer(CITY_TREES_LAYER))
    paragraph('City trees are illustrative. Most heights are estimated from trunk diameter.')
  if (view === 'landform')
    paragraph(terrainNote?.trim() || 'Terrain may be synthetic. Check the source, units and legend in Urban studio.')
  paragraph(
    `Map centre (lat, lon) ${centre.lat.toFixed(5)}, ${centre.lng.toFixed(5)} · Bearing ${Math.round(image.bearing)}° · Pitch ${Math.round(image.pitch)}°`,
  )
  paragraph(
    `PG Maps · ${image.attribution || '© OpenStreetMap contributors · Terrain Tiles · City of Prince George · Province of British Columbia'}`,
    11,
  )

  canvas.width = image.canvas.width
  canvas.height = image.canvas.height + Math.ceil((y + 10) * ratio)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image.canvas, 0, 0)
  ctx.translate(0, image.canvas.height)
  ctx.scale(ratio, ratio)
  ctx.textBaseline = 'top'
  orientation(ctx, image, width)
  for (const row of rows) {
    if (row.swatch) {
      ctx.fillStyle = row.swatch
      ctx.fillRect(row.x - 16, row.y + 2, 11, 11)
    }
    ctx.font = row.font
    ctx.fillStyle = row.font.startsWith('bold') ? '#163249' : '#44566a'
    ctx.fillText(row.text, row.x, row.y, width - margin - row.x)
  }
  const png = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Unable to encode a PNG. Try a smaller map.'))),
      'image/png',
    )
  })
  assertCurrent?.()
  downloadBlob(png, `urban-${view}-${scenario.toLowerCase()}.png`)
}
