import { DEFAULT_LOCALE } from '@/lib/format'
import { frameStamp } from '../imagery/frames'
import type { ReplayControls, Scene } from './types'

// One painter for presentation mode, PNG and video. The forecast's valid time
// is always visible, separate from the optional wall clock.
const localClock = new Intl.DateTimeFormat(DEFAULT_LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
})
const font = 'system-ui, sans-serif'
const DARK = { panel: 'rgba(7, 17, 28, .91)', foreground: '#f6fbff', accent: '#62dce6', secondary: '#c4d2dc' }
const LIGHT = { panel: 'rgba(255, 255, 255, .94)', foreground: '#0f2437', accent: '#0a6076', secondary: '#3d566a' }
type Palette = typeof DARK

// The parent credits the weather data. MapLibre also credits visible imagery
// and basemaps. Keep both on portable frames without repeating provider names.
export function combineCredits(weather: string, map?: string) {
  const split = (value: string) =>
    value
      .split(/\s*[·|]\s*/)
      .map((part) => part.trim())
      .filter(Boolean)
  // A name or valid time repeated in the weather credits can belong to a
  // different product. Deduplicate only the map control against those credits.
  const terms = split(weather)
  for (const item of split(map ?? ''))
    if (!terms.some((term) => term === item || term.startsWith(item + ' via '))) terms.push(item)
  if (
    terms.some((term) => term.includes('OpenStreetMap')) &&
    !terms.some((term) => term.includes('openstreetmap.org/'))
  ) {
    terms.push('openstreetmap.org/copyright')
  }
  return terms.join(' · ')
}

// The pressure-level readout in storm/annotations.ts appears in flight
// independently of the switch for 10 m arrows. The model clock can differ
// from the main radar or satellite time.
export function visibleStormWinds(scene: Scene) {
  if (scene.mode !== 'storm' || !scene.replay) return {}
  const { state, layers } = scene.replay
  const { volume } = layers
  const surface = state.storm.wind ? volume?.surfaceFlow : undefined
  const heightKnown = volume?.satellite || volume?.datum === 'asl' || volume?.antennaMetres != null
  const camera = heightKnown && volume?.upperWind ? scene.stormCameraRef?.current?.getCamera() : undefined
  const upper = camera?.flight && (camera.flightMix ?? 1) > 0.98 ? volume?.upperWind : undefined
  return { surface, upper }
}

function utcMinute(time: number) {
  return new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

export function exportCredits(scene: Scene, { surface, upper } = visibleStormWinds(scene)) {
  const base =
    scene.mode === 'map'
      ? scene.map?.getContainer().querySelector('.maplibregl-ctrl-attrib-inner')?.textContent?.trim()
      : ''
  const credits = [scene.attribution]
  if (upper) {
    // The decoder requires both wind products to share the same run.
    if (!surface) credits.push(upper.provider)
    credits.push('Flight wind profile valid ' + utcMinute(upper.time))
  }
  const run = upper?.issuedAt ?? surface?.issuedAt
  if (run != null) credits.push('Wind run ' + utcMinute(run))
  return combineCredits(credits.join(' · '), base)
}

// An exported storm has the scale, location, flight readout and navigator in
// its picture. Translate their footprint into caption coordinates when the
// export has a different size or orientation from the screen.
function stormFootroom(scene: Scene, width: number, height: number, panelHeight: number) {
  const canvas = scene.stormCanvasRef.current
  if (!canvas?.clientWidth || !canvas.clientHeight) return 118
  const scale = Math.min(width / canvas.clientWidth, height / canvas.clientHeight)
  const margin = (height - canvas.clientHeight * scale) / 2
  if (margin >= panelHeight) return 0
  const labels = canvas.clientWidth <= 600 ? 198 : 145
  return margin + scale * labels
}

function wrap(ctx: CanvasRenderingContext2D, content: string, width: number) {
  const lines: string[] = []
  let line = ''
  for (const word of content.trim().split(/\s+/)) {
    if (line && ctx.measureText(line + ' ' + word).width > width) {
      lines.push(line)
      line = ''
    }
    line = line ? line + ' ' + word : word
  }
  if (line) lines.push(line)
  return lines
}

function drawLegend(
  ctx: CanvasRenderingContext2D,
  legend: NonNullable<Scene['legend']>,
  x: number,
  y: number,
  width: number,
  height: number,
  { panel, foreground }: Palette,
) {
  const left = x + 24
  const span = width - 48
  const strip = y + Math.round(height * 0.41)
  ctx.fillStyle = panel
  ctx.fillRect(x, y, width, height)
  ctx.fillStyle = foreground
  ctx.textAlign = 'left'
  ctx.font = '600 12px ' + font
  ctx.fillText(
    legend.label + (legend.unit ? ' · ' + legend.unit : ''),
    x + 12,
    y + Math.round(height * 0.28),
    width - 24,
  )
  const background = ctx.createLinearGradient(left, strip, left + span, strip)
  for (const { color, position } of legend.stops) background.addColorStop(position / 100, color)
  ctx.fillStyle = background
  ctx.fillRect(left, strip, span, 9)
  ctx.fillStyle = foreground
  ctx.textAlign = 'center'
  ctx.font = '500 11px ' + font
  let last = -Infinity
  for (const [i, tick] of legend.ticks.entries()) {
    const center = left + (span * tick.position) / 100
    const label = String(tick.value)
    const half = ctx.measureText(label).width / 2
    const final = i === legend.ticks.length - 1
    if (!final && (center - half < last + 6 || left + span - center - half < 23)) continue
    ctx.fillRect(center, strip + 9, 1, 4)
    ctx.fillText(label, center, y + Math.round(height * 0.8) + (height < 64 ? 4 : 0))
    last = center + half
  }
}

// HMS is categorical. RAQDPS has a masked first class and an open upper
// class. Keep the source swatches and limits from the Air panel intact.
function drawSmokeKey(
  ctx: CanvasRenderingContext2D,
  replay: ReplayControls,
  x: number,
  y: number,
  room: number,
  { panel, foreground }: Palette,
) {
  const { state, layers } = replay
  if (!state.modelledSmoke || state.cams || Object.values(state.imagery).some(Boolean)) return
  const { product, bands, status } = layers.modelledSmoke
  if (status.state !== 'ready' || !bands?.length) return
  const width = Math.min(room, product === 'visible' ? 234 : 368)
  const step = (width - 24) / bands.length
  if (step < (product === 'visible' ? 50 : 20)) return
  const title = {
    native: 'RAQDPS PM2.5 · lower limits in µg/m³',
    visible: 'HMS · Visible smoke density',
    modelled: 'Smoke PM2.5 at 1 m · contours in µg/m³',
  }[product]
  ctx.fillStyle = panel
  ctx.fillRect(x, y, width, 58)
  ctx.fillStyle = foreground
  ctx.textAlign = 'left'
  ctx.font = '600 12px ' + font
  ctx.fillText(title, x + 12, y + 17, width - 24)
  ctx.font = '500 11px ' + font
  ctx.textAlign = 'center'
  bands.forEach(({ color, label }, i) => {
    const left = x + 12 + i * step
    ctx.fillStyle = color
    ctx.fillRect(left, y + 24, step - 1, 9)
    ctx.fillStyle = foreground
    ctx.fillText(String(label), left + (step - 1) / 2, y + 48, step - 2)
  })
}

export function drawCaptions(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  width: number,
  height: number,
  exporting: boolean,
) {
  const palette = scene.light ? LIGHT : DARK
  const { panel, foreground, accent, secondary } = palette
  // Keep the live exit button clear. The camera and other editor controls are
  // intentionally outside the parts of the viewport used for exports.
  const inset = width < 500 ? 10 : 18
  const available = width - 2 * inset
  const lower = scene.placement === 'lower'
  const toolsWidth = exporting ? 0 : 94
  const titleWidth = Math.min(490, available - (lower ? 0 : toolsWidth))
  if (titleWidth < 100 || height < 100) return
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const maxText = titleWidth - 28
  const heading = scene.headline.trim() || scene.title
  const subhead = [scene.headline.trim() && scene.title, scene.timeLabel].filter(Boolean).join('  ·  ')
  const now = new Date()
  const utc = scene.clock !== 'off' && 'Now ' + now.toISOString().slice(11, 19) + ' UTC'
  const local = scene.clock === 'both' && localClock.format(now) + ' local'
  const notesForViewer = [utc, local, scene.marked && 'Manual annotations']
  if (scene.mode === 'map' && scene.replay) {
    const { layers, state } = scene.replay
    for (const { id, label, source } of layers.images) {
      const held = state.imagery[id] && layers.imagery[id]?.shown
      if (held)
        notesForViewer.push('Held ' + label + ' · ' + frameStamp(held.time, source.service === 'gibs' && source.daily))
    }
  }
  const detail = notesForViewer.filter(Boolean).join('  ·  ')
  const credits = exporting ? exportCredits(scene) : combineCredits(scene.attribution)
  const headingSize = width < 520 ? 16 : 21
  const headingFont = '700 ' + headingSize + 'px ' + font
  const subheadFont = '600 12px ' + font
  const noteFont = '500 11px ' + font
  ctx.font = headingFont
  const lines = wrap(ctx, heading, maxText)
  ctx.font = subheadFont
  const times = wrap(ctx, subhead, maxText)
  ctx.font = noteFont
  const notes = wrap(ctx, detail, maxText)
  const sources = wrap(ctx, credits, maxText)
  const groups = [
    [lines, headingFont, foreground, headingSize + 4],
    [times, subheadFont, accent, 17],
    [notes, noteFont, foreground, 15],
    [sources, noteFont, secondary, 15],
  ] as const
  // Short titles should leave towns and storm features beside them visible.
  let blockHeight = 24
  let blockWidth = 232
  for (const [rows, style, , lineHeight] of groups) {
    ctx.font = style
    blockHeight += rows.length * lineHeight
    for (const line of rows) blockWidth = Math.max(blockWidth, ctx.measureText(line).width + 28)
  }
  // Reserve space for storm scales embedded in the source canvas or the
  // map's live attribution. A lower third moves the map key to the upper left.
  const reserve =
    scene.mode === 'storm' ? stormFootroom(scene, width, height, blockHeight + 2 * inset) : exporting ? 0 : 22
  const bottom = height - inset - reserve
  const panelTop = lower ? Math.max(inset, bottom - blockHeight) : inset
  // Keep even the last source credit inside a short output frame. An
  // overflowing block already leaves no room for a separate map key.
  const room = Math.max(bottom - inset, (height - inset * 2) / 2)
  if (blockHeight > room) {
    const fit = room / blockHeight
    ctx.translate(inset * (1 - fit), inset * (1 - fit))
    ctx.scale(fit, fit)
  }
  let top = panelTop
  ctx.fillStyle = panel
  ctx.fillRect(inset, top, Math.min(titleWidth, Math.ceil(blockWidth / 8) * 8), blockHeight)
  ctx.fillStyle = accent
  ctx.fillRect(inset, top, 4, blockHeight)
  top += 5
  for (const [rows, style, color, lineHeight] of groups) {
    ctx.font = style
    ctx.fillStyle = color
    for (const line of rows) {
      top += lineHeight
      ctx.fillText(line, inset + 16, top, maxText)
    }
  }
  if (scene.mode === 'map') {
    const space = bottom - inset - blockHeight - 10
    const maxWidth = lower ? available - toolsWidth : available
    if (scene.legend && space >= 54 && maxWidth >= 120) {
      // Keep the air-quality and forecast scales together. Short landscape
      // views can put the second scale alongside the first instead.
      const gap = 6
      const stack = !!scene.secondaryLegend && space >= 108 + gap
      const side = !!scene.secondaryLegend && !stack && maxWidth >= 440 + gap
      const w = Math.min(376, side ? (maxWidth - gap) / 2 : maxWidth)
      const h = Math.min(70, stack ? Math.floor((space - gap) / 2) : space)
      const y = lower ? inset : bottom - (stack ? 2 * h + gap : h)
      drawLegend(ctx, scene.legend, inset, y, w, h, palette)
      if (scene.secondaryLegend && (stack || side))
        drawLegend(ctx, scene.secondaryLegend, side ? inset + w + gap : inset, stack ? y + h + gap : y, w, h, palette)
    } else if (scene.providerLegend && space > 50 && maxWidth >= 120) {
      const image = scene.providerLegend
      const ratio = Math.min(1, maxWidth / image.naturalWidth, Math.min(height * 0.4, space) / image.naturalHeight)
      const w = image.naturalWidth * ratio
      const h = image.naturalHeight * ratio
      const y = lower ? inset : bottom - h
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(inset, y, w, h)
      ctx.drawImage(image, inset, y, w, h)
    } else if (scene.replay && !scene.legend && !scene.providerLegend && space >= 58) {
      drawSmokeKey(ctx, scene.replay, inset, lower ? inset : bottom - 58, maxWidth, palette)
    }
  }
  ctx.restore()
}
