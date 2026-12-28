import { clearingSchedule, slopeStakeBook, stakeText } from './builderSchedules'
import { STAKE_REASON_TEXT, stationExtras } from './stationExtras'
import { labelStation, withStationing } from './roadStationing'
import type { ExportBrand, BrandRecord, UploadedLogo } from '@/branding/model'
import { printedLogoSvg } from '@/branding/presentation'
import { exportLook, tableDesign, type TableDesign, type TableRule } from '@/branding/reportLook'
/**
 * A printable plot book in the RoadEng multi-plot shape: chapter 1 is plan-and-profile sheets
 * with a mass-haul strip, one sheet per window of road; chapter 2 is cross-section sheets at a
 * fixed interval. Every sheet is a landscape SVG on the chosen paper (`REPORT_PAPERS`) with a title
 * block. Pure: strings only.
 */
import { sectionStations, type ToGrid } from './designExports'
import { fitPanelShares, panelOrder, panelShares } from '@/lib/mapSheet/sheetLayout'
import { textWidth } from '@/lib/mapSheet/textMetrics'
import { emptyFieldText, type EmptyFields } from '@/lib/mapSheet/emptyFields'
import { horizontalCurveSummary, nearestStation } from './engine'
import { STATION_MATCH_M } from './stationAt'
import { reportingRows, rowFlags, type StationRow } from './stationReport'
import { culvertRiseM, culvertShapeOf, culvertSpanM, CULVERT_SHAPES } from './culverts/culvertShape'
import type { Culvert, CulvertAnalysis } from './engineeringTypes'
import { refuseInvalidResults } from './inputErrors'
import { unknownEarthworkSpans } from './massHaul'
import { chartPanels, chartsBandReserve, chartsSheetBody } from './chartsSheet'
import {
  chartsOptions,
  type ChartPanel,
  createRoadReportSettings,
  formatDrawingLabel,
  MAX_REPORT_SHEETS,
  parseRoadReportSettings,
  REPORT_PAPERS,
  type PlanSheetFraming,
  type ReportChapter,
  type ReportColumn,
  type RoadReportSettings,
} from './reportSettings'
import type { Alignment, MaterialQuantity, RoadAnalysis, RoadStation, TerrainMetadata } from './types'
import { terrainResolution } from './tinGround'
import { issueStamp, PLANNING_CAVEAT, type IssueStamp, type ProjectIssue } from './projectIssue'
import type { ProfileGradeLimits } from './profileAnnotations'
import { SHEET_BANDS_HEIGHT, sheetBandsSvg, sheetProfileLabelsSvg } from './plotBookProfile'
import type { PlanDisplaySettings } from './planDisplay'
import {
  sheetDisplayLegendShown,
  sheetDisplayLegendSvg,
  sheetDisplaySvg,
  type SheetDisplayEntry,
  type SheetOtherRoad,
} from './planDisplaySheet'
import {
  planFrame,
  plotBoxes,
  plotNorthSvg,
  plotPanelFit,
  plotPanels,
  plotScaleSvg,
  SHEET_FRAME,
  TITLE_BLOCK,
  DEFAULT_SECTION_GRID,
  SECTION_CELL_MARGIN,
  sectionCells,
  sectionGridFor,
  viewFit,
  type PlotBookFit,
  type PlotNeeds,
  type PlotPanelId,
} from './plotSheetLayout'
import { escapeHtml } from '@/lib/escapeHtml'

/** A station label under the road's stationing (`roadStationing.ts`). */
const formatRoadStation = (value: number) => labelStation(value)
export { SHEET_FRAME, TITLE_BLOCK } from './plotSheetLayout'
/** The charts sheet's legend and statistics strip: inside the frame, left of the title block. */
const chartsStrip = (W: number) => ({
  left: SHEET_FRAME.x + 14,
  top: H - SHEET_FRAME.y - TITLE_BLOCK.height + 4,
  width: W - 2 * SHEET_FRAME.x - TITLE_BLOCK.width - 30,
  height: TITLE_BLOCK.height - 8,
})
/** Sheet height in drawing units; the width follows the paper (`REPORT_PAPERS`, `viewWidth`). */
const H = 1123
/** Drawing units per paper millimetre across the sheet, for a fixed print scale. */
const unitsPerMm = (settings: RoadReportSettings) =>
  REPORT_PAPERS[settings.paper].viewWidth / REPORT_PAPERS[settings.paper].widthMm
const fmt = (n: number | null | undefined, d = 1) =>
  n == null || !Number.isFinite(n)
    ? '—'
    : n.toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d })
const niceStep = (span: number, target: number) => {
  const raw = span / Math.max(1, target),
    power = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 2.5, 5, 10].find((s) => s * power >= raw) ?? 10) * power
}

/** `chapter` is the id of the chapter that made the sheet, so a click on the preview can open its settings. */
type Sheet = { title: string; body: string; scale?: string; chapter?: string }
type Contours = GeoJSON.FeatureCollection<GeoJSON.MultiLineString>

/**
 * The note printed above each plan: the contour interval (and index interval and sample
 * spacing, where the contour layer records them), or a visible "Contours unavailable" when the
 * book was made without contours.
 */
function contourNote(contours: Contours | undefined, terrainCellM?: number) {
  const features = contours?.features ?? []
  if (!features.length) return { text: 'Contours unavailable', available: false }
  const recorded = (key: string) =>
    features.map((f) => Number(f.properties?.[key])).find((v) => Number.isFinite(v) && v > 0)
  const interval = recorded('interval_m'),
    spacing = recorded('preview_resolution_m')
  if (interval === undefined) return { text: 'Contours · interval not recorded', available: true }
  const metres = (v: number) => `${Number(v.toFixed(2))} m`
  const index = features.some((f) => f.properties?.index !== undefined) ? ` (index ${metres(interval * 5)})` : ''
  return {
    // Contours finer than the terrain under them are interpolation: name the terrain's own cell size so
    // "1 m from a 4.4 m grid" on 22 m regional terrain does not read as survey detail.
    text: `Contours ${metres(interval)}${index}${spacing === undefined ? '' : ` · from a ${fmt(spacing, 1)} m sample grid`}${terrainCellM !== undefined && Number.isFinite(terrainCellM) && terrainCellM > (spacing ?? interval) * 1.5 ? ` of ${fmt(terrainCellM, 1)} m terrain` : ''}`,
    available: true,
  }
}

/**
 * The block on every sheet: what the drawing is, what it was made from, who issued it and when,
 * and that it is not for construction.
 */
function titleBlock(
  project: string,
  road: string,
  terrain: TerrainMetadata,
  sheet: string,
  number: number,
  total: number,
  scale: string,
  stamp: IssueStamp,
  W: number,
  brand?: BrandRecord,
  unitsPerMm = 96 / 25.4,
  logo?: UploadedLogo | null,
  /** What an empty revision or author prints (`RoadReportSettings.emptyFields`). */
  emptyFields?: EmptyFields,
) {
  // Fit a field in its box: shrink the type first (to 70%), and only shorten what still does not fit.
  // Plain clipping cut "Rev A - draft for review" to "Rev A - draft for rev…" at full size.
  const shown = (text: string, max: number) => {
    const room = Math.floor(max / 0.7)
    return text.length > room ? `${text.slice(0, room - 1)}…` : text
  }
  const size = (text: string, max: number, full: number) => {
    const length = shown(text, max).length
    return `font-size="${Number((length > max ? Math.max(full * 0.7, (full * max) / length) : full).toFixed(2))}"`
  }
  // Anchored in the sheet border's bottom-right corner (`SHEET_FRAME`): 2 units short of the border
  // and a thinner outline, it read as a box floating inside the frame.
  const x = W - SHEET_FRAME.x - TITLE_BLOCK.width,
    y = H - SHEET_FRAME.y - TITLE_BLOCK.height,
    split = x + 470
  const author = [stamp.preparedBy, stamp.organisation].filter(Boolean).join(', ')
  const revision = stamp.revision
    ? `Rev ${stamp.revision.replace(/^rev(ision)?\.?\s*/i, '')}`
    : emptyFieldText(emptyFields, 'Rev not recorded', 'Rev')
  // Left empty, the field keeps its label so it can be written in by hand.
  const preparedBy = author
    ? `Prepared by ${author}`
    : emptyFieldText(emptyFields, 'Prepared by: not recorded', 'Prepared by:')
  return `<g font-family="system-ui,sans-serif" fill="#111827" data-role="title-block"><rect x="${x}" y="${y}" width="${TITLE_BLOCK.width}" height="${TITLE_BLOCK.height}" fill="#fff" stroke="#111827" stroke-width="${SHEET_FRAME.stroke}"/><line x1="${x}" x2="${x + TITLE_BLOCK.width}" y1="${y + 30}" y2="${y + 30}" stroke="#111827"/><line x1="${split}" x2="${split}" y1="${y + 30}" y2="${y + TITLE_BLOCK.height}" stroke="#111827"/><text x="${x + 10}" y="${y + 21}" ${size(project, 44, 16)} font-weight="700">${escapeHtml(shown(project, 44))}</text><text x="${x + 610}" y="${y + 21}" ${size(revision, 22, 13)} font-weight="700" text-anchor="end" data-role="revision">${escapeHtml(shown(revision, 22))}</text><text x="${x + 10}" y="${y + 45}" ${size(road, 62, 12)}>${escapeHtml(shown(road, 62))}</text><text x="${x + 10}" y="${y + 60}" ${size(sheet, 62, 12)} font-weight="600">${escapeHtml(shown(sheet, 62))}</text><text x="${x + 10}" y="${y + 75}" ${size(`${terrain.name} · ${terrain.verticalReference}`, 84, 10)} fill="#4b5563">${escapeHtml(shown(`${terrain.name} · ${terrain.verticalReference}`, 84))}</text><text x="${x + 10}" y="${y + 89}" ${size(preparedBy, 84, 10)} data-role="prepared-by">${escapeHtml(shown(preparedBy, 84))}</text><text x="${x + 10}" y="${y + 104}" font-size="10" fill="#b45309">${escapeHtml(PLANNING_CAVEAT)}</text><text x="${split + 10}" y="${y + 48}" font-size="12" font-weight="600">Sheet ${number} of ${total}</text><text x="${split + 10}" y="${y + 63}" ${size(scale, 24, 10)}>${escapeHtml(shown(scale, 24))}</text><text x="${split + 10}" y="${y + 80}" font-size="10" font-weight="600" data-role="issued">Issued ${escapeHtml(stamp.date)}</text>${brand || logo ? printedLogoSvg(brand, logo, split + 10, y + 82, 130, 28, unitsPerMm) : `<text x="${split + 10}" y="${y + 104}" font-size="10" fill="#4b5563">DDC Access</text>`}</g>`
}

/** One plan-and-profile sheet for the stations between `start` and `end`. */
function planProfileSheet(
  analysis: RoadAnalysis,
  start: number,
  end: number,
  toGrid: ToGrid,
  contours: Contours | undefined,
  settings: RoadReportSettings,
  chapter: ReportChapter,
  projectName: string,
  alignment: Alignment,
  gradeLimits?: ProfileGradeLimits,
  terrainCellM?: number,
  framing?: PlanSheetFraming,
  /** The project's plan display, for a chapter drawn in one of its configurations. */
  planDisplay?: {
    settings: PlanDisplaySettings | undefined
    reachM: number
    /** The project's other roads, drawn in their non-selected look where they cross the frame. */
    otherRoads?: readonly SheetOtherRoad[]
  },
) {
  // Value bands take room from the plan and the profile; without them the sheet is laid out as before.
  const bandsOn = !!settings.subviews.bands && settings.subviews.profile
  const W = REPORT_PAPERS[settings.paper].viewWidth
  const inWindow = analysis.stations.filter((s) => s.chainage >= start - 1e-6 && s.chainage <= end + 1e-6)
  if (inWindow.length < 2) return null
  // Plan: projected metres, rotated so the window runs left to right.
  const grid = inWindow.map((s) => toGrid(s.coordinate))
  const [x0, y0] = grid[0],
    [x1, y1] = grid[grid.length - 1]
  // A framing set by hand turns the plan counter-clockwise from the first-to-last alignment and moves
  // its frame over the ground; without one every term below is the automatic framing's.
  const angle = Math.atan2(y1 - y0, x1 - x0) - ((framing?.turnDeg ?? 0) * Math.PI) / 180
  const panRight = framing?.rightM ?? 0,
    panUp = framing?.upM ?? 0
  const rotate = ([x, y]: [number, number]): [number, number] => {
    const dx = x - x0,
      dy = y - y0
    return [dx * Math.cos(-angle) - dy * Math.sin(-angle), dx * Math.sin(-angle) + dy * Math.cos(-angle)]
  }
  const offsetPoint = (s: RoadStation, offset: number) => {
    const bearing = ((s.bearing + 90) * Math.PI) / 180,
      R = 6371008.8,
      lat = (s.coordinate[1] * Math.PI) / 180
    return toGrid([
      s.coordinate[0] + ((Math.sin(bearing) * offset) / (R * Math.cos(lat))) * (180 / Math.PI),
      s.coordinate[1] + ((Math.cos(bearing) * offset) / R) * (180 / Math.PI),
    ])
  }
  const local = grid.map(rotate)
  const reach =
    Math.max(
      ...inWindow.map((s) =>
        Math.max(Math.abs(s.leftDaylightM ?? s.leftWidth), Math.abs(s.rightDaylightM ?? s.rightWidth)),
      ),
      15,
    ) + 15
  const minX = Math.min(...local.map((p) => p[0])),
    maxX = Math.max(...local.map((p) => p[0]))
  const minY = Math.min(...local.map((p) => p[1])) - reach,
    maxY = Math.max(...local.map((p) => p[1])) + reach
  // The views' boxes down the sheet: the plot book's own, or the chapter's layout (`plotSheetLayout.ts`).
  const shown = { plan: settings.subviews.plan, profile: settings.subviews.profile, mass: settings.subviews.mass }
  const boxes = plotBoxes(W, bandsOn, shown, chapter.layout)
  const box = (id: PlotPanelId, fallback: { top: number; height: number }) => boxes[id] ?? fallback
  const planBox = box('plan', { top: 40, height: bandsOn ? 320 : 380 })
  const plan = { left: 60, top: planBox.top, width: W - 120, height: planBox.height }
  const physicalScale =
    chapter.horizontalScale === null ? null : (1000 / chapter.horizontalScale) * unitsPerMm(settings)
  const scale = physicalScale ?? Math.min(plan.width / Math.max(1, maxX - minX), plan.height / Math.max(1, maxY - minY))
  const px = ([x, y]: [number, number]) =>
    [
      plan.left + (x - minX - panRight) * scale + (plan.width - (maxX - minX) * scale) / 2,
      plan.top + plan.height / 2 - (y - (minY + maxY) / 2 - panUp) * scale,
    ] as const
  const line = (points: [number, number][]) =>
    points
      .map(
        (p, i) =>
          `${i ? 'L' : 'M'}${px(rotate(p))
            .map((v) => v.toFixed(1))
            .join(',')}`,
      )
      .join(' ')
  const side = (key: 'width' | 'daylight', sign: number) =>
    line(
      inWindow.map((s) => {
        const offset =
          key === 'width'
            ? sign * (sign < 0 ? s.leftWidth : s.rightWidth)
            : sign *
              Math.abs((sign < 0 ? s.leftDaylightM : s.rightDaylightM) ?? (sign < 0 ? s.leftWidth : s.rightWidth))
        return offsetPoint(s, offset)
      }),
    )
  const clipId = `plan-${Math.round(start)}`
  const contourPaths = (settings.subviews.contours ? (contours?.features ?? []) : [])
    .map((feature) => {
      const index = feature.properties?.index
      const d = feature.geometry.coordinates.map((part) => line(part.map((c) => toGrid([c[0], c[1]])))).join(' ')
      return `<path d="${d}" fill="none" stroke="${index ? '#9ca3af' : '#d1d5db'}" stroke-width="${index ? 0.9 : 0.5}"/>`
    })
    .join('')
  const note = settings.subviews.contours
    ? contourNote(contours, terrainCellM)
    : { text: 'Contours hidden', available: true }
  const noteSvg = `<text x="${plan.left + plan.width}" y="${plan.top - 10}" font-size="12" text-anchor="end"${note.available ? ' fill="#4b5563"' : ' fill="#b45309" font-weight="700"'}>${escapeHtml(note.text)}</text>`
  const tickEvery = niceStep(end - start, 12)
  const ticks = inWindow
    .filter(
      (s) =>
        Math.abs(s.chainage / tickEvery - Math.round(s.chainage / tickEvery)) < 1e-6 ||
        s === inWindow[0] ||
        s === inWindow[inWindow.length - 1],
    )
    .map((s) => {
      const a = px(rotate(offsetPoint(s, -6))),
        b = px(rotate(offsetPoint(s, 6))),
        label = px(rotate(offsetPoint(s, 10)))
      const text = formatDrawingLabel(settings.stationLabel, {
        station: formatRoadStation(s.chainage).replace(/\.0$/, ''),
        grade: s.gradePercent,
        ground: s.groundElevation,
        design: s.designElevation,
        radius: s.curveRadiusM,
        road: alignment.name,
        project: projectName,
      })
      // A station at the frame's edge (the window's first and last) is labelled inside the frame,
      // not centred on the edge where the clip cut "0+000" to "000".
      const at = px(rotate(offsetPoint(s, 0)))
      const inside = at[0] >= plan.left && at[0] <= plan.left + plan.width
      const half = textWidth(text, 11) / 2 + 2
      const x = label[0] + settings.labelOffsetX
      const labelX = inside ? Math.min(Math.max(x, plan.left + half), plan.left + plan.width - half) : x
      return `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#111827"/><text x="${labelX.toFixed(1)}" y="${(label[1] + settings.labelOffsetY).toFixed(1)}" font-size="11" text-anchor="middle">${escapeHtml(text)}</text>`
    })
    .join('')
  const north = (-angle * 180) / Math.PI
  const bar = niceStep((plan.width / scale) * 0.25, 1)
  const frame = planFrame(W, planBox)
  // A chapter drawn in a plan display configuration takes the live plan's linework and shading
  // (`planDisplaySheet.ts`); without one the sheet keeps its own, exactly as before.
  const displayed =
    chapter.planDisplayId !== undefined
      ? sheetDisplaySvg({
          settings: planDisplay?.settings,
          configurationId: chapter.planDisplayId,
          alignment,
          analysis: { ...analysis, stations: inWindow },
          reachM: planDisplay?.reachM ?? reach,
          path: (points) => line(points.map((c) => toGrid(c))),
          project: (point) => px(rotate(toGrid(point))),
          unitsPerPt: (unitsPerMm(settings) * 25.4) / 72,
          // The grid is projected metres, so the plan's scale is sheet units per metre on the ground.
          unitsPerM: scale,
          idPrefix: `pd-${chapter.id}-${clipId}`,
          frame: plan,
          otherRoads: planDisplay?.otherRoads,
        })
      : null
  const roadLinework = displayed
    ? displayed.svg
    : `<path d="${side('daylight', -1)}" fill="none" stroke="#a16207" stroke-dasharray="6 4"/><path d="${side('daylight', 1)}" fill="none" stroke="#a16207" stroke-dasharray="6 4"/><path d="${side('width', -1)}" fill="none" stroke="#4b5563"/><path d="${side('width', 1)}" fill="none" stroke="#4b5563"/><path d="${line(grid)}" fill="none" stroke="#c026d3" stroke-width="2"/>`
  const planSvg = `<clipPath id="${clipId}"><rect x="${plan.left}" y="${plan.top}" width="${plan.width}" height="${plan.height}"/></clipPath><rect x="${plan.left}" y="${plan.top}" width="${plan.width}" height="${plan.height}" fill="none" stroke="#111827"/><g clip-path="url(#${clipId})">${contourPaths}${roadLinework}${ticks}</g>${plotNorthSvg(frame, north, chapter.layout)}${plotScaleSvg(frame, bar, bar * scale, chapter.layout)}<text x="${plan.left}" y="${plan.top - 10}" font-size="14" font-weight="600">Plan · ${formatRoadStation(start)} to ${formatRoadStation(end)}${framingNote(framing)}</text>${noteSvg}`

  // Profile with a mass-haul strip, sharing the station scale.
  const profileBox = box(
    'profile',
    bandsOn ? { top: 410, height: 798 - 410 - 24 - SHEET_BANDS_HEIGHT } : { top: 470, height: 330 },
  )
  const profile = { left: 90, top: profileBox.top, width: W - 150, height: profileBox.height }
  // The strip's title sits under the profile's station labels (profile bottom + 16), not on them.
  const massBox = box('mass', { top: 850, height: 110 })
  const mass = { left: 90, top: massBox.top, width: W - 150, height: massBox.height }
  // The station grid runs on down through the mass haul where it follows the profile directly.
  const gridThroughMass =
    settings.subviews.mass &&
    mass.top > profile.top &&
    !(settings.subviews.plan && plan.top > profile.top && plan.top < mass.top)
  const prepared = inWindow.map((s) => s.section.find((p) => Math.abs(p.offset) < 1e-7)?.preparedGround ?? null)
  const zs = inWindow
    .flatMap((s, i) => [s.groundElevation, s.designElevation, prepared[i]])
    .filter((v): v is number => v !== null)
  const zLow = Math.min(...zs) - 2,
    zHigh = Math.max(...zs) + 2
  const sx = (c: number) => profile.left + (c - start) * (physicalScale ?? profile.width / Math.max(1, end - start))
  const verticalScale = (physicalScale ?? profile.height / Math.max(1, zHigh - zLow)) * chapter.verticalExaggeration
  // What the sheet actually draws: auto-fit scales each axis to its own frame, so the setting alone (1×)
  // misstated a profile drawn at about 3× and changing from sheet to sheet.
  const drawnExaggeration = verticalScale / (physicalScale ?? profile.width / Math.max(1, end - start))
  const sy = (z: number) => profile.top + profile.height / 2 - (z - (zLow + zHigh) / 2) * verticalScale
  const pathOf = (values: (number | null)[], y: (v: number) => number) => {
    let pen = false
    return inWindow
      .map((s, i) => {
        const v = values[i]
        if (v === null || !Number.isFinite(v)) {
          pen = false
          return ''
        }
        const out = `${pen ? 'L' : 'M'}${sx(s.chainage).toFixed(1)},${y(v).toFixed(1)}`
        pen = true
        return out
      })
      .join(' ')
  }
  const zStep = niceStep(zHigh - zLow, 6)
  const zGrid = Array.from(
    { length: Math.floor((zHigh - zLow) / zStep) + 2 },
    (_, i) => Math.ceil(zLow / zStep) * zStep + i * zStep,
  )
    .filter((z) => z <= zHigh)
    .map(
      (z) =>
        `<line x1="${profile.left}" x2="${profile.left + profile.width}" y1="${sy(z).toFixed(1)}" y2="${sy(z).toFixed(1)}" stroke="#e5e7eb"/><text x="${profile.left - 8}" y="${(sy(z) + 4).toFixed(1)}" font-size="11" text-anchor="end">${fmt(z, zStep < 1 ? 1 : 0)}</text>`,
    )
    .join('')
  const sGrid = Array.from(
    { length: Math.floor((end - start) / tickEvery) + 2 },
    (_, i) => Math.ceil(start / tickEvery) * tickEvery + i * tickEvery,
  )
    .filter((c) => c <= end + 1e-6)
    .map(
      (c) =>
        `<line x1="${sx(c).toFixed(1)}" x2="${sx(c).toFixed(1)}" y1="${profile.top}" y2="${gridThroughMass ? mass.top + mass.height : profile.top + profile.height}" stroke="#e5e7eb"/><text x="${sx(c).toFixed(1)}" y="${profile.top + profile.height + 16}" font-size="11" text-anchor="middle">${formatRoadStation(c).replace(/\.0$/, '')}</text>`,
    )
    .join('')
  const masses = inWindow.map((s) => s.massM3)
  const known = masses.filter((v): v is number => v !== null)
  const mLow = Math.min(0, ...known),
    mHigh = Math.max(0, ...known)
  const my = (m: number) => mass.top + mass.height - ((m - mLow) / Math.max(1, mHigh - mLow)) * mass.height
  // Road with unknown earthwork is shaded: the balance is drawn through it, carrying the known work.
  const unknownEarthwork = unknownEarthworkSpans(inWindow)
  const unknownBands = unknownEarthwork
    .map(
      (span) =>
        `<rect x="${sx(span.start).toFixed(1)}" y="${mass.top}" width="${Math.max(1.5, sx(span.end) - sx(span.start)).toFixed(1)}" height="${mass.height}" fill="#b45309" fill-opacity="0.2" data-role="unknown-earthwork"/>`,
    )
    .join('')
  const grades = inWindow
    .slice(1)
    .filter((s, i) => i % Math.max(1, Math.round(inWindow.length / 10)) === 0 && s.gradePercent !== null)
    .map(
      (s) =>
        `<text x="${(sx(s.chainage) + settings.labelOffsetX).toFixed(1)}" y="${(Math.min(sy(s.designElevation ?? zLow), sy(s.groundElevation ?? s.designElevation ?? zLow)) - 6 + settings.labelOffsetY).toFixed(1)}" font-size="10" text-anchor="middle" fill="#0f766e">${escapeHtml(formatDrawingLabel(settings.gradeLabel, { grade: s.gradePercent, station: formatRoadStation(s.chainage), ground: s.groundElevation, design: s.designElevation, radius: s.curveRadiusM, road: alignment.name, project: projectName }))}</text>`,
    )
    .join('')
  const preparedLine = prepared.some((z) => z !== null)
    ? `<path d="${pathOf(prepared, sy)}" fill="none" stroke="#d97706" stroke-dasharray="4 3" stroke-width="1.5" data-role="prepared-ground"/>`
    : ''
  const profileSvg = `<text x="${profile.left}" y="${profile.top - 10}" font-size="14" font-weight="600">Profile · ground (brown), design (teal)</text><rect x="${profile.left}" y="${profile.top}" width="${profile.width}" height="${profile.height}" fill="none" stroke="#111827"/>${zGrid}${sGrid}<path d="${pathOf(
    inWindow.map((s) => s.groundElevation),
    sy,
  )}" fill="none" stroke="#a07845" stroke-width="1.6"/><path d="${pathOf(
    inWindow.map((s) => s.designElevation),
    sy,
  )}" fill="none" stroke="#0d9488" stroke-width="2.2"/>${preparedLine}${grades}<text x="${profile.left - 50}" y="${profile.top + profile.height / 2}" font-size="11" transform="rotate(-90 ${profile.left - 50} ${profile.top + profile.height / 2})" text-anchor="middle">Elevation (m)</text><text x="${mass.left}" y="${mass.top - 8}" font-size="12" font-weight="600">Mass haul (m³)${unknownEarthwork.length ? ' · shaded: earthwork unknown, balance carried across' : ''}</text>${unknownBands}<rect x="${mass.left}" y="${mass.top}" width="${mass.width}" height="${mass.height}" fill="none" stroke="#111827"/><line x1="${mass.left}" x2="${mass.left + mass.width}" y1="${my(0).toFixed(1)}" y2="${my(0).toFixed(1)}" stroke="#9ca3af"/><path d="${pathOf(masses, my)}" fill="none" stroke="#7c3aed" stroke-width="1.6"/><text x="${mass.left - 8}" y="${mass.top + 10}" font-size="10" text-anchor="end">${fmt(mHigh, 0)}</text><text x="${mass.left - 8}" y="${mass.top + mass.height}" font-size="10" text-anchor="end">${fmt(mLow, 0)}</text>`
  const massStart = profileSvg.indexOf(`<text x="${mass.left}" y="${mass.top - 8}"`)
  const labelsSvg = settings.subviews.profileLabels
    ? sheetProfileLabelsSvg({ analysis, alignment, start, end, sx, sy, top: profile.top, limits: gradeLimits })
    : ''
  const profileOnly = profileSvg.slice(0, massStart) + labelsSvg
  const bandsSvg = bandsOn
    ? sheetBandsSvg({
        analysis,
        alignment,
        start,
        end,
        sx,
        left: profile.left,
        width: profile.width,
        top: profile.top + profile.height + 24,
      })
    : ''
  const massOnly = profileSvg.slice(massStart)
  const curves =
    settings.curveTablePosition === 'plan-sheet' && settings.subviews.plan
      ? curveInset(alignment, start, end, W, plan.top + 25)
      : ''
  const legendEntries: SheetDisplayEntry[] = displayed
    ? [
        ...(settings.subviews.plan ? displayed.legend : []),
        { label: 'Ground', color: '#a07845', shape: 'line', dash: null },
        { label: 'Design', color: '#0d9488', shape: 'line', dash: null },
        { label: 'Mass', color: '#7c3aed', shape: 'line', dash: null },
      ]
    : []
  const legend = !settings.subviews.legend
    ? ''
    : displayed
      ? sheetDisplayLegendSvg(legendEntries, 60, 982, W - 120, 'Legend:', `pdl-${chapter.id}-${clipId}`)
      : '<text x="60" y="982" font-size="11" fill="#4b5563">Legend: centreline magenta · formation grey · catch lines dashed brown · ground brown · design teal · mass purple</text>'
  const scaleNote = chapter.horizontalScale === null ? 'Auto-fit' : `Horizontal 1:${chapter.horizontalScale}`
  // What each view needs to draw all of itself: at a fixed scale the plan and the profile are as tall as they are.
  const needs: PlotNeeds =
    physicalScale === null ? {} : { plan: (maxY - minY) * scale, profile: (zHigh - zLow) * verticalScale }
  const legendLeftOut =
    settings.subviews.legend && displayed
      ? legendEntries.length - sheetDisplayLegendShown(legendEntries, W - 120, 'Legend:')
      : 0
  const svg = `${settings.subviews.plan ? planSvg + curves : ''}<clipPath id="profile-${clipId}"><rect x="0" y="${profile.top - 32}" width="${W}" height="${profile.height + 58}"/></clipPath>${settings.subviews.profile ? `<g clip-path="url(#profile-${clipId})">${profileOnly}</g>${bandsSvg}` : ''}${settings.subviews.mass ? massOnly : ''}${legend}<text x="60" y="1000" font-size="10">${escapeHtml(scaleNote)} · profile vertical exaggeration ${physicalScale === null ? `${drawnExaggeration.toFixed(1)}× on this sheet` : `${chapter.verticalExaggeration}×`}${chapter.horizontalScale !== null || chapter.verticalExaggeration !== 1 ? ' · plots clipped to their frames' : ''}</text>`
  return { svg, needs, legendLeftOut }
}

/** What a plan's heading says about a framing set by hand, or nothing for the automatic one. */
function framingNote(framing: PlanSheetFraming | undefined) {
  if (!framing) return ''
  const parts = [
    framing.turnDeg ? `turned ${fmt(Math.abs(framing.turnDeg), 1)}° ${framing.turnDeg > 0 ? 'left' : 'right'}` : '',
    framing.rightM ? `moved ${fmt(Math.abs(framing.rightM), 1)} m ${framing.rightM > 0 ? 'right' : 'left'}` : '',
    framing.upM ? `moved ${fmt(Math.abs(framing.upM), 1)} m ${framing.upM > 0 ? 'up' : 'down'}` : '',
  ].filter(Boolean)
  return parts.length ? ` · framing set by hand: ${escapeHtml(parts.join(', '))}` : ''
}

/** The framing set for the plan sheet whose window holds its station; the first listed wins. */
export function planSheetFraming(
  chapter: Pick<ReportChapter, 'planSheets'>,
  start: number,
  end: number,
  last: boolean,
): PlanSheetFraming | undefined {
  return chapter.planSheets?.find((f) => f.atM >= start - 1e-6 && (f.atM < end - 1e-6 || (last && f.atM <= end + 1e-6)))
}

/** A culvert's opening as a section label prints it: the diameter of a round pipe, else span × rise. */
function culvertOpening(culvert: Culvert | undefined) {
  if (!culvert) return ''
  const mm = (m: number) => fmt(m * 1000, 0)
  const shape = culvertShapeOf(culvert)
  const barrels = (culvert.barrels ?? 1) > 1 ? `${culvert.barrels} × ` : ''
  return shape === 'round'
    ? ` · ${barrels}${mm(culvert.diameterM)} mm pipe`
    : ` · ${barrels}${CULVERT_SHAPES.find((s) => s.value === shape)?.label.toLowerCase() ?? shape} ${mm(culvertSpanM(culvert))} × ${mm(culvertRiseM(culvert))} mm`
}

/** A culvert drawn on its section sheet: its analysis, its entry and how far its station is from the section's. */
export type SectionCulvert = { analysis: CulvertAnalysis; culvert?: Culvert; offsetM: number }

/**
 * Each culvert in the range at the calculated station at its chainage, which the engine always
 * places (`engineeringKnots`). A culvert whose station is not calculated (an older analysis) takes
 * the nearest one, and its label says how far off that is.
 */
export function culvertSections(
  analysis: RoadAnalysis,
  alignment: Alignment,
  rangeStart: number,
  rangeEnd: number,
): Map<number, SectionCulvert[]> {
  const byIndex = new Map<number, SectionCulvert[]>()
  for (const c of analysis.engineering?.culverts ?? []) {
    if (!(c.chainage >= rangeStart - 1e-6 && c.chainage <= rangeEnd + 1e-6)) continue
    const station = nearestStation(analysis.stations, c.chainage)
    if (!station) continue
    const entry = alignment.engineering?.culverts.find((x) => x.id === c.id)
    const list = byIndex.get(station.index) ?? []
    list.push({ analysis: c, culvert: entry, offsetM: c.chainage - station.chainage })
    byIndex.set(station.index, list)
  }
  return byIndex
}

/**
 * The barrel on a section: its invert and crown from the culvert's own profile, each point placed at
 * its offset across the station (negative left, `sectionGeometry`). A skewed barrel is drawn as its
 * projection on the section line.
 */
function culvertBarrelSvg(
  station: RoadStation,
  culvert: CulvertAnalysis,
  x: (offset: number) => number,
  y: (z: number) => number,
) {
  const R = 6371008.8,
    lat = (station.coordinate[1] * Math.PI) / 180,
    bearing = (station.bearing * Math.PI) / 180
  const offsetOf = ([lng, la]: [number, number]) => {
    const east = ((lng - station.coordinate[0]) * Math.PI * R * Math.cos(lat)) / 180,
      north = ((la - station.coordinate[1]) * Math.PI * R) / 180
    return east * Math.cos(bearing) - north * Math.sin(bearing)
  }
  const points = culvert.profile.filter(
    (p) => p.invertElevation !== null && p.crownElevation !== null && Number.isFinite(p.invertElevation),
  )
  if (points.length < 2) return ''
  const along = points.map((p) => ({ o: offsetOf(p.coordinate as [number, number]), p }))
  if (along.some((a) => !Number.isFinite(a.o))) return ''
  const outline = [
    ...along.map((a) => `${x(a.o).toFixed(1)},${y(a.p.invertElevation!).toFixed(1)}`),
    ...[...along].reverse().map((a) => `${x(a.o).toFixed(1)},${y(a.p.crownElevation!).toFixed(1)}`),
  ].join(' ')
  return `<polygon points="${outline}" fill="#2563eb" fill-opacity="0.25" stroke="#1d4ed8" stroke-width="1.2" data-role="culvert-barrel"/>`
}

/** Walls, barriers and sub-cuts on a section sheet, as the section chart colours them. */
const STRUCTURE_FILL: Record<string, string> = {
  'cut-wall': '#64748b',
  'fill-wall': '#475569',
  barrier: '#dc2626',
  'sub-cut': '#7c3aed',
  'wall-backfill': '#a16207',
}
function sectionSheet(
  stations: RoadStation[],
  settings: RoadReportSettings,
  chapter: ReportChapter,
  projectName: string,
  roadName: string,
  /** Culverts by the index of the station they are drawn at (`culvertSections`). */
  culverts?: Map<number, SectionCulvert[]>,
) {
  const W = REPORT_PAPERS[settings.paper].viewWidth
  const { columns } = chapter.sectionGrid ?? DEFAULT_SECTION_GRID
  const { cellW, cellH } = sectionCells(W, chapter.sectionGrid ?? DEFAULT_SECTION_GRID)
  // The sections' drawn sizes at a fixed scale, and how many are cut at their cell's clip.
  let cut = 0,
    widest = 0,
    tallest = 0
  const svg = stations
    .map((s, index) => {
      const ox = 60 + (index % columns) * cellW,
        oy = 40 + Math.floor(index / columns) * cellH
      const values = s.section
        .flatMap((p) => [p.ground, p.design, p.preparedGround ?? null])
        .filter((v): v is number => v !== null && Number.isFinite(v))
      if (!values.length) return ''
      const half = Math.max(...s.section.map((p) => Math.abs(p.offset)), 1)
      const low = Math.min(...values) - 1,
        high = Math.max(...values) + 1
      // One scale for both axes inside the cell, so the batters keep their true slope.
      const scale =
        chapter.horizontalScale === null
          ? Math.min((cellW - 30) / (2 * half), (cellH - 60) / Math.max(1, high - low))
          : (1000 / chapter.horizontalScale) * unitsPerMm(settings)
      if (chapter.horizontalScale !== null) {
        widest = Math.max(widest, 2 * half * scale)
        tallest = Math.max(tallest, (high - low) * scale)
        if (
          2 * half * scale > cellW - SECTION_CELL_MARGIN.w + 1 ||
          (high - low) * scale > cellH - SECTION_CELL_MARGIN.h + 1
        )
          cut++
      }
      const x = (o: number) => ox + cellW / 2 + o * scale,
        y = (z: number) => oy + cellH - 30 - (z - low) * scale
      const pathOf = (key: 'ground' | 'design' | 'preparedGround') => {
        let pen = false
        return s.section
          .map((p) => {
            const z = p[key]
            if (z == null || !Number.isFinite(z)) {
              pen = false
              return ''
            }
            const out = `${pen ? 'L' : 'M'}${x(p.offset).toFixed(1)},${y(z).toFixed(1)}`
            pen = true
            return out
          })
          .join(' ')
      }
      const here = culverts?.get(s.index) ?? []
      const labelText = here
        .map(
          (c) =>
            `${/^culvert\b/i.test(c.analysis.name) ? '' : 'Culvert '}${c.analysis.name}${culvertOpening(c.culvert)}${Math.abs(c.offsetM) > STATION_MATCH_M ? ` · at ${formatRoadStation(c.analysis.chainage)}, nearest section ${fmt(Math.abs(c.offsetM), 2)} m ${c.offsetM > 0 ? 'back' : 'ahead'}` : ''}`,
        )
        .join('; ')
      // Over the drawing on a white backing, so the centreline does not run through it; shrunk to the cell.
      const labelSize = Math.min(11, (11 * (cellW - 28)) / Math.max(1, textWidth(labelText, 11, 'bold')))
      const labelWidth = textWidth(labelText, labelSize, 'bold') + 8
      const culvertLabel = here.length
        ? `<rect x="${(ox + cellW / 2 - labelWidth / 2).toFixed(1)}" y="${oy + 28}" width="${labelWidth.toFixed(1)}" height="${(labelSize + 5).toFixed(1)}" fill="#fff"/><text x="${ox + cellW / 2}" y="${(oy + 28 + labelSize + 1).toFixed(1)}" font-size="${Number(labelSize.toFixed(2))}" font-weight="600" text-anchor="middle" fill="#1d4ed8" data-role="culvert-section">${escapeHtml(labelText)}</text>`
        : ''
      const barrels = here.map((c) => culvertBarrelSvg(s, c.analysis, x, y)).join('')
      return `<g${here.length ? ' data-culvert="true"' : ''}><rect x="${ox + 4}" y="${oy + 4}" width="${cellW - 8}" height="${cellH - 8}" fill="none" stroke="${here.length ? '#1d4ed8' : '#d1d5db'}"/><text x="${ox + cellW / 2}" y="${oy + 22}" font-size="13" font-weight="600" text-anchor="middle">${escapeHtml(formatDrawingLabel(settings.stationLabel, { station: formatRoadStation(s.chainage), grade: s.gradePercent, ground: s.groundElevation, design: s.designElevation, radius: s.curveRadiusM, road: roadName, project: projectName }))}</text><clipPath id="section-${chapter.id}-${index}"><rect x="${ox + 8}" y="${oy + 28}" width="${cellW - 16}" height="${cellH - 54}"/></clipPath><g clip-path="url(#section-${chapter.id}-${index})"><line x1="${x(0)}" x2="${x(0)}" y1="${oy + 28}" y2="${oy + cellH - 26}" stroke="#e11d48" stroke-dasharray="4 3"/><path d="${pathOf('ground')}" fill="none" stroke="#6b7280" stroke-width="1.3"/><path d="${pathOf('design')}" fill="none" stroke="#0d9488" stroke-width="2"/>${s.section.some((p) => p.preparedGround !== undefined) ? `<path d="${pathOf('preparedGround')}" fill="none" stroke="#d97706" stroke-dasharray="4 3" stroke-width="1.3" data-role="prepared-ground"/>` : ''}${(
        s.structures ?? []
      )
        .filter((st) => st.outline.every(([o, z]) => Number.isFinite(o) && Number.isFinite(z)))
        .map(
          (st) =>
            `<polygon points="${st.outline.map(([o, z]) => `${x(o).toFixed(1)},${y(z).toFixed(1)}`).join(' ')}" fill="${STRUCTURE_FILL[st.kind]}" fill-opacity="${st.kind === 'sub-cut' ? 0.25 : 0.6}" stroke="${STRUCTURE_FILL[st.kind]}" data-role="${st.kind}"/>`,
        )
        .join(
          '',
        )}${barrels}</g>${culvertLabel}<text x="${ox + 12}" y="${oy + cellH - 12}" font-size="10">L · cut ${fmt(s.cutAreaM2)} m² · fill ${fmt(s.fillAreaM2)} m² · CL ${fmt(s.designElevation, 2)}</text><text x="${ox + cellW - 12}" y="${oy + cellH - 12}" font-size="10" text-anchor="end">R</text></g>`
    })
    .join('')
  return { svg, cut, widest, tallest }
}

function curveRows(alignment: Alignment, start = 0, end = Infinity): string[][] {
  return horizontalCurveSummary(alignment)
    .filter((c) => c.end >= start && c.start <= end)
    .map((c, i) => [
      `H${i + 1}`,
      formatRoadStation(c.start),
      formatRoadStation(c.end),
      fmt(c.radius, 2),
      fmt(c.length, 2),
    ])
}
function curveInset(alignment: Alignment, start: number, end: number, W: number, y = 65) {
  const rows = curveRows(alignment, start, end)
  if (!rows.length) return ''
  const x = W - 530,
    width = 450,
    height = 50 + Math.min(8, rows.length) * 22
  const headers = ['Curve', 'BC', 'EC', 'R (m)', 'L (m)']
  return `<g><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#fff" fill-opacity="0.95" stroke="#9ca3af"/><text x="${x + 8}" y="${y + 18}" font-size="12" font-weight="600">Horizontal curves${rows.length > 8 ? ' · first 8 in this window' : ''}</text>${[headers, ...rows.slice(0, 8)].map((row, i) => row.map((cell, j) => `<text x="${x + 8 + j * 88}" y="${y + 38 + i * 22}" font-size="10">${escapeHtml(cell)}</text>`).join('')).join('')}</g>`
}
/** The table design the book being drawn sets its tables in (`plotBookHtml` sets it); null keeps PGMaps' grid. */
let SHEET_TABLE: TableDesign | null = null
/** A rule across a tabulated sheet's table, `pt` thick on a sheet drawn about 1.33 units a point. */
const sheetRule = (r: TableRule | undefined, x1: number, x2: number, y: number) =>
  r ? `<line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" stroke="${r.colour}" stroke-width="${r.pt * 1.33}"/>` : ''

function tableSheets(title: string, headers: string[], rows: string[][], note: string, W: number): Sheet[] {
  const result: Sheet[] = []
  const width = (W - 120) / headers.length
  const fontSize = headers.length > 8 ? 9 : 11
  const chars = Math.max(10, Math.floor((width - 16) / (fontSize * 0.58)))
  const wrap = (text: string): string[] => {
    if (!text.length) return ['']
    const lines: string[] = []
    for (let offset = 0; offset < text.length; offset += chars) lines.push(text.slice(offset, offset + chars))
    return lines
  }
  const headerLines = headers.map(wrap)
  const rowHeight = (cells: string[][]) => Math.max(...cells.map((c) => c.length), 1) * 13 + 10
  const d = SHEET_TABLE
  // In the brand's design: its head (labels in tracked capitals), banding, rules under each row and frame.
  const designedRow = (
    d: TableDesign,
    cells: string[][],
    top: number,
    height: number,
    heading: boolean,
    rowIndex: number,
  ) => {
    const fill = heading ? d.header.fill : d.body.band && rowIndex % 2 ? d.body.band : d.body.fill
    const text = (lines: string[], j: number) => {
      const spec = heading ? d.header : j === 0 && d.first ? d.first : null
      const label = !!spec?.label
      const size = label ? fontSize * 0.85 : fontSize
      return `<text x="${68 + j * width}" y="${top + 17}" font-size="${size}"${spec ? ` fill="${spec.colour}"` : ''}${spec?.bold ? ' font-weight="600"' : ''}${label ? ` letter-spacing="${d.tracking}em"` : ''}>${lines.map((line, k) => `<tspan x="${68 + j * width}" dy="${k ? 13 : 0}">${escapeHtml(label ? line.toUpperCase() : line)}</tspan>`).join('')}</text>`
    }
    return `<g>${fill ? `<rect x="60" y="${top}" width="${W - 120}" height="${height}" fill="${fill}"/>` : ''}${heading ? sheetRule(d.frame.top ?? d.frame.outer, 60, W - 60, top) : ''}${sheetRule(heading ? (d.header.rule ?? d.body.rule) : d.body.rule, 60, W - 60, top + height)}${cells.map(text).join('')}</g>`
  }
  const drawRow = (cells: string[][], top: number, height: number, heading: boolean, rowIndex: number) =>
    d
      ? designedRow(d, cells, top, height, heading, rowIndex)
      : `<g><rect x="60" y="${top}" width="${W - 120}" height="${height}" fill="${heading ? '#e5e7eb' : rowIndex % 2 ? '#fff' : '#f9fafb'}" stroke="#d1d5db"/>${cells.map((lines, j) => `<text x="${68 + j * width}" y="${top + 17}" font-size="${fontSize}"${heading ? ' font-weight="600"' : ''}>${lines.map((line, k) => `<tspan x="${68 + j * width}" dy="${k ? 13 : 0}">${escapeHtml(line)}</tspan>`).join('')}</text>`).join('')}</g>`
  const headingHeight = rowHeight(headerLines)
  let y = 120 + headingHeight
  let table = drawRow(headerLines, 120, headingHeight, true, 0)
  const finish = () => {
    if (result.length >= MAX_REPORT_SHEETS)
      throw Error('The report table exceeds the sheet budget; increase its interval or shorten the range.')
    result.push({
      title,
      body: `<text x="60" y="65" font-size="20" font-weight="600">${escapeHtml(title)}</text><text x="60" y="90" font-size="11" fill="#4b5563">${escapeHtml(note)}</text>${table}`,
      scale: 'Tabulated engineering values',
    })
    table = drawRow(headerLines, 120, headingHeight, true, 0)
    y = 120 + headingHeight
  }
  if (!rows.length) table += '<text x="68" y="175" font-size="12">No available records in this range.</text>'
  for (const [rowIndex, row] of rows.entries()) {
    const cells = row.map(wrap)
    const count = Math.max(...cells.map((c) => c.length), 1)
    // Very long review text continues on another sheet, retaining all text rather than clipping it.
    for (let offset = 0; offset < count; offset += 50) {
      const fragment = cells.map((lines) => lines.slice(offset, offset + 50))
      const height = rowHeight(fragment)
      if (y + height > H - 170) finish()
      table += drawRow(fragment, y, height, false, rowIndex)
      y += height
    }
  }
  finish()
  if (result.length > 1)
    result.forEach((sheet, i) => {
      sheet.title = `${title} · ${i + 1}/${result.length}`
    })
  return result
}
/**
 * The schedule's columns, read from the station table's rows (`reportingRows`). Volumes are each
 * row's total since the previous row; with volumes printed, the flags also say what road with
 * unknown earthwork a row leaves out (`rowFlags`).
 */
const SCHEDULE_COLUMNS: Record<ReportColumn, { title: string; value: (r: StationRow, summed: boolean) => string }> = {
  station: { title: 'Station (m)', value: (r) => formatRoadStation(r.station.chainage) },
  ground: { title: 'Ground (m)', value: (r) => fmt(r.station.groundElevation, 2) },
  design: { title: 'Design (m)', value: (r) => fmt(r.station.designElevation, 2) },
  grade: { title: 'Grade (%)', value: (r) => fmt(r.station.gradePercent, 2) },
  cutArea: { title: 'Cut (m²)', value: (r) => fmt(r.station.cutAreaM2, 2) },
  fillArea: { title: 'Fill (m²)', value: (r) => fmt(r.station.fillAreaM2, 2) },
  cutVolume: { title: 'Cut since previous row (m³)', value: (r) => fmt(r.cutVolume, 2) },
  fillVolume: { title: 'Fill since previous row (m³)', value: (r) => fmt(r.fillVolume, 2) },
  mass: { title: 'Mass (m³)', value: (r) => fmt(r.station.massM3, 2) },
  flags: { title: 'Flags', value: (r, summed) => (summed ? rowFlags(r) : r.station.flags).join('; ') || '—' },
}

/** Same linear average-end-area rule as the engine, clipped analytically at report boundaries. */
export function rangedMaterialQuantities(analysis: RoadAnalysis, startM: number, endM: number): MaterialQuantity[] {
  const engineering = analysis.engineering
  if (!engineering) return []
  return engineering.materials.map((material) => {
    let bank = 0
    for (let i = 1; i < analysis.stations.length; i++) {
      const a = analysis.stations[i - 1],
        b = analysis.stations[i]
      const start = Math.max(a.chainage, startM),
        end = Math.min(b.chainage, endM)
      if (!a.complete || !b.complete || end <= start || b.chainage <= a.chainage) continue
      const left = engineering.stations[i - 1]?.materialAreas.find(
        (row) => row.materialId === material.materialId,
      )?.cutAreaM2
      const right = engineering.stations[i]?.materialAreas.find(
        (row) => row.materialId === material.materialId,
      )?.cutAreaM2
      if (left == null || right == null) continue
      const preparation = (station: RoadStation) =>
        (station.preparationAreas ?? [])
          .filter((row) => (row.materialId ?? '__unclassified') === material.materialId)
          .reduce((sum, row) => sum + row.areaM2, 0)
      const areaA = left + preparation(a),
        areaB = right + preparation(b)
      const fractionA = (start - a.chainage) / (b.chainage - a.chainage),
        fractionB = (end - a.chainage) / (b.chainage - a.chainage)
      bank += ((areaA + (areaB - areaA) * fractionA + areaA + (areaB - areaA) * fractionB) / 2) * (end - start)
    }
    const ratio = material.bankCutM3 > 0 ? bank / material.bankCutM3 : 0
    return {
      ...material,
      bankCutM3: bank,
      usableCompactedM3: material.usableCompactedM3 * ratio,
      unusableBankM3: material.unusableBankM3 * ratio,
      excavationCost: material.excavationCost * ratio,
    }
  })
}

export function plotBookHtml(...args: Parameters<typeof plotBookHtmlInChainage>): string {
  return plotBook(...args).html
}

/**
 * The plot book and, for each plan-and-profile or cross-section chapter, what its sheets leave out
 * (`PlotBookFit`): a view cut at its frame at a fixed scale, legend entries, sections cut at their cell.
 */
export function plotBook(...args: Parameters<typeof plotBookHtmlInChainage>): { html: string; fits: PlotBookFit[] } {
  // The export brand's table design over the book's tabulated sheets, for this call (`tableSheets`).
  const before = SHEET_TABLE
  const look = exportLook(args[0].branding)
  SHEET_TABLE = look?.table ? tableDesign(look.table) : null
  try {
    // Stations are named by the road's own start station and equations (`roadStationing.ts`).
    return withStationing(args[0].alignment.stationing, () => plotBookHtmlInChainage(...args))
  } finally {
    SHEET_TABLE = before
  }
}

function plotBookHtmlInChainage({
  projectName,
  alignment,
  analysis,
  terrain,
  toGrid,
  contours,
  sheetLengthM = 250,
  sectionIntervalM = 20,
  settings: rawSettings,
  issue,
  today,
  gradeLimits,
  branding,
  logo,
  planDisplay,
  sectionReachM,
  otherRoads,
}: {
  projectName: string
  /** The project's plan display, for chapters drawn in one of its configurations (`planDisplayId`). */
  planDisplay?: PlanDisplaySettings
  /**
   * The project's other roads with their analyses, drawn on such a chapter's plan where they cross
   * its frame. Never read by a chapter without a configuration.
   */
  otherRoads?: readonly SheetOtherRoad[]
  /** The project's section reach, for a batter drawn out past it on such a chapter. */
  sectionReachM?: number
  branding?: ExportBrand
  /** The user's own logo (`printedLogo`), printed in each title block in place of the brand's. */
  logo?: UploadedLogo | null
  alignment: Alignment
  analysis: RoadAnalysis
  terrain: TerrainMetadata
  toGrid: ToGrid
  /** Missing or empty prints "Contours unavailable" on every plan. */
  contours?: Contours
  sheetLengthM?: number
  sectionIntervalM?: number
  settings?: RoadReportSettings
  /**
   * Printed in every title block. A missing author or revision prints its label alone, or "not
   * recorded" when the settings' `emptyFields` is `stated`.
   */
  issue?: ProjectIssue
  /** The day of printing, used when the stamp has no date of issue. */
  today?: Date
  /** The project's grade limits, for the over-limit tangents the curve-labels subview draws. */
  gradeLimits?: ProfileGradeLimits
}): { html: string; fits: PlotBookFit[] } {
  // Drawing sheets go to the people who build the road: they are not printed from results that
  // leave an input out. The report is, with a stamp (`INVALID_INPUT_RULES`, `exportCatalog.ts`).
  refuseInvalidResults('Plot book', analysis)
  const stamp = issueStamp(issue, today)
  const settings = parseRoadReportSettings(rawSettings)
  // Preserve the original function's interval arguments for existing callers without settings.
  if (rawSettings === undefined)
    for (const chapter of settings.chapters) {
      chapter.sheetLengthM = sheetLengthM
      chapter.sectionIntervalM = sectionIntervalM
    }
  parseRoadReportSettings(settings)
  const W = REPORT_PAPERS[settings.paper].viewWidth
  const sheets: Sheet[] = []
  const fits: PlotBookFit[] = []
  let chapterId = ''
  const add = (...next: Sheet[]) => {
    if (sheets.length + next.length > MAX_REPORT_SHEETS)
      throw Error(`The report exceeds ${MAX_REPORT_SHEETS} sheets; shorten ranges or increase intervals.`)
    sheets.push(...next.map((sheet) => ({ ...sheet, chapter: chapterId })))
  }
  const chapters = [...settings.chapters]
  if (settings.curveTablePosition === 'chapter' && !chapters.some((c) => c.kind === 'curves'))
    chapters.push({
      ...createRoadReportSettings().chapters[0],
      id: 'curve-table',
      title: 'Horizontal curves',
      kind: 'curves',
    })
  for (const chapter of chapters) {
    chapterId = chapter.id
    const rangeStart = Math.min(analysis.length, chapter.startM ?? 0)
    const rangeEnd = Math.min(analysis.length, chapter.endM ?? analysis.length)
    if (rangeEnd < rangeStart) throw Error(`Chapter ${chapter.title} starts after the road end.`)
    if (chapter.kind === 'plan-profile') {
      // Width available to the shared profile station scale, converted from paper millimetres.
      const physicalWindow =
        chapter.horizontalScale === null
          ? Infinity
          : (((W - 150) / W) * REPORT_PAPERS[settings.paper].widthMm * chapter.horizontalScale) / 1000
      const window = Math.min(chapter.sheetLengthM, physicalWindow)
      if (Math.ceil((rangeEnd - rangeStart) / window) > MAX_REPORT_SHEETS - sheets.length)
        throw Error(`The report exceeds ${MAX_REPORT_SHEETS} sheets; shorten ranges or increase intervals.`)
      const bands = !!settings.subviews.bands && settings.subviews.profile
      const shown = { plan: settings.subviews.plan, profile: settings.subviews.profile, mass: settings.subviews.mass }
      const drawChapter = (drawn: ReportChapter) => {
        const needs: PlotNeeds[] = []
        const pages: Sheet[] = []
        let legendLeftOut = 0
        for (let start = rangeStart; start < rangeEnd - 1e-6; start += window) {
          const end = Math.min(rangeEnd, start + window)
          const sheet = planProfileSheet(
            analysis,
            start,
            end,
            toGrid,
            contours,
            settings,
            drawn,
            projectName,
            alignment,
            gradeLimits,
            // A RoadEng TIN by its point spacing, not the grid kept over its box.
            terrainResolution(terrain).spacingM,
            planSheetFraming(drawn, start, end, end >= rangeEnd - 1e-6),
            { settings: planDisplay, reachM: sectionReachM ?? 60, otherRoads },
          )
          if (!sheet) continue
          needs.push(sheet.needs)
          legendLeftOut = Math.max(legendLeftOut, sheet.legendLeftOut)
          pages.push({
            title: `${drawn.title} ${formatRoadStation(start)}–${formatRoadStation(end)}`,
            body: sheet.svg,
            scale:
              drawn.horizontalScale === null
                ? `${Number(window.toFixed(1))} m per sheet`
                : `H 1:${drawn.horizontalScale}, V×${drawn.verticalExaggeration}`,
          })
        }
        return { needs, pages, legendLeftOut }
      }
      let drawn = chapter
      let pass = drawChapter(chapter)
      // *Make room automatically*: a view its sheets need taller takes room from views with room to spare. A view's
      // need at a fixed scale does not depend on its box, so the sheets are drawn again once at the fitted heights.
      if (chapter.layout?.panels?.fit) {
        const panels = plotPanels(W, bands, shown)
        const fit = plotPanelFit(W, bands, shown, chapter.layout, pass.needs)
        if (fit.some((panel) => panel.hidden)) {
          const sizes = fitPanelShares(
            panelShares(panels, chapter.layout.panels),
            Object.fromEntries(fit.map((panel) => [panel.id, panel.needed])),
          ) as Partial<Record<PlotPanelId, number>>
          const order = panelOrder(panels, chapter.layout.panels)
          drawn = { ...chapter, layout: { ...chapter.layout, panels: { ...chapter.layout.panels, order, sizes } } }
          pass = drawChapter(drawn)
        }
      }
      add(...pass.pages)
      fits.push({
        kind: 'plan-profile',
        chapter: chapter.id,
        title: chapter.title,
        panels: plotPanelFit(W, bands, shown, drawn.layout, pass.needs),
        legendLeftOut: pass.legendLeftOut,
      })
    } else if (chapter.kind === 'charts') {
      // The whole range (or sheet-length windows of it) as profile, grade and mass-haul charts.
      const window = Math.max(50, chapter.sheetLengthM)
      if (Math.ceil((rangeEnd - rangeStart) / window) > MAX_REPORT_SHEETS - sheets.length)
        throw Error(`The report exceeds ${MAX_REPORT_SHEETS} sheets; shorten ranges or increase intervals.`)
      const options = chartsOptions(chapter)
      const drawCharts = (layout: ReportChapter['layout']) => {
        const needs: Partial<Record<ChartPanel, number>>[] = []
        const pages: Sheet[] = []
        for (let start = rangeStart; start < rangeEnd - 1e-6; start += window) {
          const end = Math.min(rangeEnd, start + window)
          const body = chartsSheetBody({
            analysis,
            alignment,
            start,
            end,
            W,
            limits: gradeLimits,
            // Curve-point labels are sized for 250 m sheets; across a whole road they pile into white boxes.
            profileLabels: false,
            options,
            strip: chartsStrip(W),
            layout,
            report: (need) => needs.push(need),
          })
          if (body)
            pages.push({
              title: `${chapter.title} ${formatRoadStation(start)}–${formatRoadStation(end)}`,
              body,
              scale: 'Fitted to the sheet',
            })
        }
        return { needs, pages }
      }
      // The charts' slots as the sheet lays them out, for their shares; the band's reserve is the same on every sheet.
      const own = Object.entries(chartPanels(W, options.panels, chartsBandReserve(options))).map(([id, box]) => ({
        id: id as ChartPanel,
        rect: { x: box!.left, y: box!.top, w: box!.width, h: box!.height },
      }))
      let layout = chapter.layout
      let pass = drawCharts(layout)
      // *Make room automatically*: a chart too short for its axis takes room from charts with some to spare.
      if (layout?.panels?.fit) {
        const fit = viewFit(own, layout, pass.needs)
        if (fit.some((panel) => panel.hidden)) {
          const sizes = fitPanelShares(
            panelShares(own, layout.panels),
            Object.fromEntries(fit.map((panel) => [panel.id, panel.needed])),
          )
          layout = { ...layout, panels: { ...layout.panels, order: panelOrder(own, layout.panels), sizes } }
          pass = drawCharts(layout)
        }
      }
      add(...pass.pages)
      fits.push({
        kind: 'charts',
        chapter: chapter.id,
        title: chapter.title,
        panels: viewFit(own, layout, pass.needs),
        legendLeftOut: 0,
      })
    } else if (chapter.kind === 'sections' || chapter.kind === 'schedule') {
      const inRange = (s: RoadStation) => s.chainage >= rangeStart - 1e-6 && s.chainage <= rangeEnd + 1e-6
      if (chapter.kind === 'sections') {
        // A section at every culvert too, between the interval's sections where it falls there.
        const culverts = culvertSections(analysis, alignment, rangeStart, rangeEnd)
        const picked = new Map(
          sectionStations(analysis, chapter.sectionIntervalM)
            .filter(inRange)
            .map((s) => [s.index, s]),
        )
        for (const index of culverts.keys()) picked.set(index, analysis.stations[index])
        const sections = [...picked.values()].sort((a, b) => a.chainage - b.chainage)
        const grid = chapter.sectionGrid ?? DEFAULT_SECTION_GRID
        const perSheet = grid.columns * grid.rows
        let cut = 0,
          widest = 0,
          tallest = 0
        for (let i = 0; i < sections.length; i += perSheet) {
          const drawn = sectionSheet(
            sections.slice(i, i + perSheet),
            settings,
            chapter,
            projectName,
            alignment.name,
            culverts,
          )
          cut += drawn.cut
          widest = Math.max(widest, drawn.widest)
          tallest = Math.max(tallest, drawn.tallest)
          add({
            title: `${chapter.title} ${formatRoadStation(sections[i].chainage)}–${formatRoadStation(sections[Math.min(sections.length, i + perSheet) - 1].chainage)}`,
            body: drawn.svg,
            scale: `Sections @ ${chapter.sectionIntervalM} m${culverts.size ? ' and culverts' : ''}, ${chapter.horizontalScale === null ? '1:1 axes' : `1:${chapter.horizontalScale}`}`,
          })
        }
        fits.push({
          kind: 'sections',
          chapter: chapter.id,
          title: chapter.title,
          cut,
          total: sections.length,
          grid,
          room: cut ? sectionGridFor(W, widest, tallest) : grid,
        })
      } else {
        // The station table's rows (`reportingRows`): the same stations `sectionStations` picks, each
        // volume summed over the whole interval since the previous row.
        const rows = reportingRows(analysis, analysis.stations, chapter.sectionIntervalM).filter((r) =>
          inRange(r.station),
        )
        const summed = chapter.columns.some((c) => c === 'cutVolume' || c === 'fillVolume')
        add(
          ...tableSheets(
            chapter.title,
            chapter.columns.map((c) => SCHEDULE_COLUMNS[c].title),
            rows.map((r) => chapter.columns.map((c) => SCHEDULE_COLUMNS[c].value(r, summed))),
            summed
              ? 'Reporting interval selects existing analytical stations; each volume is the total since the previous row of the whole road, as in the station table. A row that holds road with unknown earthwork reports its known part and says so. Unknown values remain —.'
              : 'Reporting interval selects existing analytical stations; interval volumes retain their calculation interval. Unknown values remain —.',
            W,
          ),
        )
      }
    } else if (chapter.kind === 'curves') {
      add(
        ...tableSheets(
          chapter.title,
          ['Curve', 'BC', 'EC', 'Radius (m)', 'Arc (m)'],
          curveRows(alignment, rangeStart, rangeEnd),
          'Fitted horizontal arcs intersecting the selected range. BC/EC refer to the circular portion of spiralled curves.',
          W,
        ),
      )
    } else if (chapter.kind === 'structures') {
      const rows = (analysis.engineering?.culverts ?? [])
        .filter((c) => c.chainage >= rangeStart && c.chainage <= rangeEnd)
        .map((c) => [
          c.name,
          formatRoadStation(c.chainage),
          fmt(c.barrelLengthM, 2),
          fmt(c.coverM, 2),
          fmt(c.gradePercent, 2),
          fmt(c.installedCost, 2),
          c.warnings.join('; ') || '—',
        ])
      add(
        ...tableSheets(
          chapter.title,
          ['Structure', 'Station', 'Length (m)', 'Cover (m)', 'Grade (%)', 'Cost (CAD)', 'Review'],
          rows,
          'Entered structures; geometric cover and grade are not hydraulic or structural approval.',
          W,
        ),
      )
    } else if (chapter.kind === 'stakes' || chapter.kind === 'clearing') {
      // The builder's tables (`builderSchedules.ts`), at the chapter's section interval.
      const extras = stationExtras(alignment, analysis, toGrid)
      const inRange = (chainage: number) => chainage >= rangeStart - 1e-6 && chainage <= rangeEnd + 1e-6
      if (chapter.kind === 'stakes')
        add(
          ...tableSheets(
            chapter.title,
            [
              'Station',
              'Why',
              'Left stake',
              'Hinge L (m)',
              'CL C/F (m)',
              'Formation (m)',
              'Hinge R (m)',
              'Right stake',
            ],
            slopeStakeBook(alignment, analysis, extras, chapter.sectionIntervalM)
              .filter((r) => inRange(r.station.chainage))
              .map(({ station: s, extra: e, reasons }) => {
                const hinge = (c: (typeof e.catch)['left']) =>
                  c ? `${c.hinge === 'ditch' ? 'D ' : ''}${fmt(c.hingeOffsetM, 1)}` : '—'
                return [
                  formatRoadStation(s.chainage),
                  reasons
                    .filter((r) => r !== 'interval')
                    .map((r) => STAKE_REASON_TEXT[r])
                    .join(', '),
                  stakeText(e.catch.left),
                  hinge(e.catch.left),
                  fmt(e.centreDepthM, 2),
                  fmt(s.designElevation, 2),
                  hinge(e.catch.right),
                  stakeText(e.catch.right),
                ]
              }),
            'Stakes read cut (C) or fill (F) from the catch to the hinge (D: ditch bottom, else formation edge), then the distance from the centreline. Engineering Manual Table 5-10 points; a guide only, stake from the field survey.',
            W,
          ),
        )
      else
        add(
          ...tableSheets(
            chapter.title,
            [
              'Station',
              'Sidehill (%)',
              'Catch L (m)',
              'Catch R (m)',
              'Clear L (m)',
              'Clear R (m)',
              'Clear W (m)',
              'Area (m²)',
            ],
            clearingSchedule(analysis, extras, chapter.sectionIntervalM)
              .filter((r) => inRange(r.station.chainage))
              .map(({ station: s, extra: e, areaM2 }) => [
                formatRoadStation(s.chainage),
                fmt(e.sidehillPercent, 0),
                fmt(e.catch.left?.offsetM, 1),
                fmt(e.catch.right?.offsetM, 1),
                fmt(e.clearingM.left, 1),
                fmt(e.clearingM.right, 1),
                fmt(e.clearingWidthM, 1),
                fmt(areaM2, 0),
              ]),
            'Clearing widths station by station (Engineering Manual §3.5.3): to each catch point plus preparation margins. Area is since the previous row.',
            W,
          ),
        )
    } else if (chapter.kind === 'materials') {
      add(
        ...tableSheets(
          chapter.title,
          ['Material', 'Purpose', 'Bank cut (m³)', 'Usable (m³)', 'Waste (bank m³)', 'Excavation (CAD)'],
          rangedMaterialQuantities(analysis, rangeStart, rangeEnd).map((m) => [
            m.name,
            m.purpose,
            fmt(m.bankCutM3, 2),
            fmt(m.usableCompactedM3, 2),
            fmt(m.unusableBankM3, 2),
            fmt(m.excavationCost, 2),
          ]),
          `Material quantities ${formatRoadStation(rangeStart)}–${formatRoadStation(rangeEnd)} over supported sections; includes separately removed site preparation.`,
          W,
        ),
      )
    }
  }
  const pages = sheets
    .map(
      (sheet, i) =>
        `<section class="sheet"><svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif" role="img" aria-label="${escapeHtml(sheet.title)}"${sheet.chapter ? ` data-chapter="${escapeHtml(sheet.chapter)}"` : ''}><rect width="${W}" height="${H}" fill="#fff"/><rect x="${SHEET_FRAME.x}" y="${SHEET_FRAME.y}" width="${W - 2 * SHEET_FRAME.x}" height="${H - 2 * SHEET_FRAME.y}" fill="none" stroke="#111827" stroke-width="${SHEET_FRAME.stroke}"/>${sheet.body}${titleBlock(projectName, alignment.name, terrain, sheet.title, i + 1, sheets.length, sheet.scale ?? 'Tabulated values', stamp, W, branding?.brand, W / REPORT_PAPERS[settings.paper].widthMm, logo, settings.emptyFields)}</svg></section>`,
    )
    .join('')
  const paper = REPORT_PAPERS[settings.paper]
  return {
    fits,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(projectName)} · plot book</title><style>@page{size:${paper.cssSize};margin:0}body{margin:0;background:#e5e7eb}.sheet{width:${paper.widthMm}mm;height:${paper.heightMm}mm;margin:12px auto;background:#fff;break-after:page}.sheet svg{width:100%;height:100%;display:block}@media print{body{background:none}.sheet{margin:0}}</style></head><body>${pages}</body></html>`,
  }
}
