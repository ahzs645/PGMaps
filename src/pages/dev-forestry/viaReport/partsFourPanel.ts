/**
 * Report parts for the four-panel VIA (`four-panel-via` and `four-panel-post-harvest` recipes): a declaration of the
 * method, the viewing duration classes, the viewpoint selection table, a summary form with one column per viewpoint,
 * a two-person sign-off, and one 11 × 17 sheet per viewpoint with its facts down the side and four pictures two to a
 * row (field photograph, bare-earth analysis, before harvest, after harvest).
 *
 * The same parts serve a pre-harvest assessment and a post-harvest check: `ReportContext.recipeOptions.harvestPhase`
 * (`planned`, the default, or `harvested`) changes only their wording, never a figure. Structure only, never branding:
 * the words are PGMaps' own, every value the run's, the scene's or the reviewer's. Each viewpoint's judgements are its
 * group's step 4 (`viewAssessment`): the run's assessment at its station, the capture's elsewhere, none where step 4
 * does not apply. Registered in `registry.ts`. No DOM or network access.
 */
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { alteration } from '@/lib/forestry/viaFigure/alteration'
import { VISUAL_QUALITY_CLASSES, type VisualQualityClassId } from '../vqo'
import {
  DESIGN_ELEMENTS,
  ROADS_VISIBILITY,
  SCALE_TERMS,
  SHAPE_TERMS,
  table2Range,
  VISIBLENESS_TERMS,
  VIA_RATINGS,
  VIEWPOINT_TYPES,
  type DesignRating,
  type ViaAssessment,
  type ViaRatingId,
} from '../via'
import { atAssessmentStation, judgedOcular } from '../viaDocument/facts'
import { andList, type DocumentViewpoint } from '../viaDocument/resolve'
import { CLASS_NAMES, DISTANCE_SCALES, type ClassCode } from '../viaDocument/scales'
import { CLASS_GUIDE_COLORS } from './matrices'
import {
  field,
  fields,
  heading,
  text,
  type FieldRow,
  type FigureSlot,
  type ReportBlock,
  type SheetHead,
  type VqoDefinitions,
} from './model'
import {
  blank,
  CLASS_CODES_BY_ID,
  CLASS_ORDER,
  eyeElevation,
  objectiveOf,
  printedSlots,
  resolved,
  showsMissing,
  viewDirection,
  type PartOutput,
  type ReportContext,
  type ReportPart,
} from './parts'
import { afterSlot, beforeSlot } from './partsFigures'

// ------------------------------------------------------------------ shared pieces

/** Whether the report checks a harvest already made (`four-panel-post-harvest`) or assesses a proposal. */
export const harvested = (ctx: ReportContext) => ctx.recipeOptions?.harvestPhase === 'harvested'

/** The words that change with the phase. */
function phaseWords(ctx: ReportContext) {
  return harvested(ctx)
    ? {
        alteration: 'harvested',
        proposal: 'the harvest',
        year: 'Harvest year',
        area: 'Harvested area',
        after: 'Rendering, post harvest',
        before: 'Rendering, pre harvest',
        design: 'Harvest design',
      }
    : {
        alteration: 'proposed',
        proposal: 'the proposal',
        year: 'Planned harvest year',
        area: 'Planned harvest area',
        after: 'Rendering, post harvest',
        before: 'Rendering, pre harvest',
        design: 'Proposed design',
      }
}

type ViewJudgement = Pick<
  ViaAssessment,
  'ocular' | 'design' | 'designTotal' | 'roads' | 'retentionFactor' | 'y' | 'adjusted' | 'rating'
>

/**
 * The step 4 a viewpoint is rated with: its capture's (its group's step 4 on its own captured figure) away from the
 * run's station, the run's assessment at it, else none.
 */
export function viewAssessment(ctx: ReportContext, vp: DocumentViewpoint): ViewJudgement | null {
  if (vp.captured) return vp.captured.assessment
  return atAssessmentStation(vp) ? ctx.assessment : null
}

const RATING_WORD: Record<DesignRating, string> = { [-1]: 'Good', 0: 'Moderate', 1: 'Poor' }
const signed = (value: number) => (value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0')
const pct = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined || !Number.isFinite(value) ? '' : `${value.toFixed(digits)}%`
/** A viewpoint's column heading on the summary form: "VP 3" by its number, else its place in the list. */
export const columnName = (vp: Pick<DocumentViewpoint, 'n'>, i: number) => `VP ${vp.n ?? i + 1}`

/** The final rating's place on the 1-to-5 scale the summary form prints (1 well met … 5 clearly not met). */
export const RATING_SCALE: readonly ViaRatingId[] = ['well-met', 'met', 'inconclusive', 'not-met', 'clearly-not-met']

/**
 * A table without the columns named in `droppable` that no row fills: a figure the run, the scene and the views all
 * lack (an elevation no view kept) is left out rather than printed as an empty line in every row. Nothing a reviewer
 * writes by hand is ever droppable.
 */
export function withoutBlankColumns(
  columns: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
  droppable: readonly string[],
): { columns: string[]; rows: string[][] } {
  const keep = columns.map((column, i) => !droppable.includes(column) || rows.some((row) => (row[i] ?? '') !== ''))
  return {
    columns: columns.filter((_, i) => keep[i]),
    rows: rows.map((row) => row.filter((_, i) => keep[i])),
  }
}

/** "Yes", "No" or blank, never a guess. */
const yesNo = (value: boolean | null) => (value === null ? '' : value ? 'Yes' : 'No')

/** BC Albers easting and northing, rounded to the metre, from the view's place; blank without one. */
export function albersOf(vp: Pick<DocumentViewpoint, 'lngLat'>): { x: string; y: string } {
  if (!vp.lngLat) return { x: '', y: '' }
  const [x, y] = lngLatToAlbers(vp.lngLat[0], vp.lngLat[1])
  return Number.isFinite(x) && Number.isFinite(y)
    ? { x: Math.round(x).toString(), y: Math.round(y).toString() }
    : { x: '', y: '' }
}

/** The view's place as "latitude, longitude" to five places, or blank. */
export const latLng = (vp: Pick<DocumentViewpoint, 'lngLat'>) =>
  vp.lngLat ? `${vp.lngLat[1].toFixed(5)}, ${vp.lngLat[0].toFixed(5)}` : ''

/** The class the figure reads as on the format's scale, by its code ("PR"), or blank. */
const figureClass = (ctx: ReportContext, vp: DocumentViewpoint) => resolved(ctx, vp.name)?.printed?.classCode ?? null

/** The class by eye for a view, its code, or null. */
function ocularCode(judgement: ViewJudgement | null): ClassCode | null {
  const id = judgement?.ocular?.classId
  return id ? (CLASS_CODES_BY_ID[id] ?? null) : null
}

/** Whether a class (by eye, or on the figure) is within the objective; null when either is unknown. */
function within(code: ClassCode | null, objective: ClassCode | null): boolean | null {
  if (!code || !objective) return null
  return CLASS_ORDER.indexOf(code) <= CLASS_ORDER.indexOf(objective)
}

const typeLabel = (vp: DocumentViewpoint) => {
  const type = vp.review?.viewpointType
  const found = VIEWPOINT_TYPES.find((entry) => entry.id === type)
  return found ? `${found.id}: ${found.label}` : ''
}

// ------------------------------------------------------------------ declaration

/**
 * The declaration a signing professional makes about how the assessment was done: the method as the run did it, and
 * what the signatories confirm. The method lines are the run's; the confirmations are the format's own words.
 */
const declaration: ReportPart = {
  id: 'four-panel-declaration',
  title: 'Declaration',
  sources: ['28', '29'],
  build: (ctx) => {
    const w = phaseWords(ctx)
    const method = [
      `Viewpoints were chosen where the public views the landform, and their places, eye heights and directions recorded (${ctx.facts.viewpoints.length} viewpoint${ctx.facts.viewpoints.length === 1 ? '' : 's'}).`,
      `The landform was delineated as seen from the viewpoints, and the ${w.alteration} openings and existing disturbance mapped on it.`,
      `Each view was rendered from ${ctx.method.terrain}, with timber drawn from ${ctx.method.vegetation}${ctx.method.drawnBy ? ` (drawn by ${ctx.method.drawnBy})` : ''}.`,
      'Field photographs, where taken, were lined up with the rendered view from the same place.',
      'The percent alteration in perspective view was measured on each render, and the definition of the objective assessed by eye.',
    ]
    return {
      blocks: [
        heading('Declaration'),
        text(`This visual impact assessment of ${w.proposal} was carried out as follows:`, 'fixed'),
        { kind: 'list', items: method, ordered: true, source: 'run' },
        ...(blank(ctx.office.renderMethod)
          ? [text(`Rendering method, as recorded: ${blank(ctx.office.renderMethod)}.`, 'reviewer')]
          : []),
        text(
          `The signatories confirm that the assessment was done by these steps under their supervision; that, in their professional opinion, ${w.proposal} is consistent with the visual quality objective as the Forest Planning and Practices Regulation defines it, to the extent the summary form rates it; and that the assessment holds for ${w.proposal} as mapped and the viewpoints as listed. ${harvested(ctx) ? 'Ground harvested beyond the mapped shapes, or another viewpoint, needs it done again.' : 'A change to either needs it done again.'}`,
          'fixed',
        ),
      ],
    }
  },
}

// ------------------------------------------------------------------ viewing duration

/** The viewing duration classes and how a viewer on land or on water comes to each (handbook 3.2.1's types). */
const viewingDuration: ReportPart = {
  id: 'viewing-duration',
  title: 'Viewing duration',
  sources: ['28', '29'],
  build: () => ({
    blocks: [
      heading('Viewing duration', 3),
      {
        kind: 'table',
        columns: ['Duration', 'On land', 'On water', 'Viewpoint type'],
        rows: [
          ['Glimpse (under 10 seconds)', 'Passing a gap in roadside timber', 'Passing a point or an island', '1'],
          [
            'Sustained',
            'Travelling toward or alongside the view for more than a minute',
            'Crossing open water toward the view',
            '2, 3',
          ],
          ['Static, short term', 'A rest stop, pullout or trailhead', 'A day-use site or an anchorage', '4'],
          ['Static, long term', 'A community, a residence or a lodge', 'A marina, a resort or a waterfront home', '5'],
        ],
        note: 'The types are the 2022 handbook’s (3.2.1); the examples are PGMaps’ own.',
        source: 'fixed',
      },
    ],
  }),
}

// ------------------------------------------------------------------ viewpoint selection

/** The viewpoints with their number, direction, place and why each was chosen. */
const viewpointSelection: ReportPart = {
  id: 'viewpoint-selection',
  title: 'Viewpoint selection',
  sources: ['28', '29'],
  build: (ctx) => {
    const vps = ctx.facts.viewpoints
    if (!vps.length)
      return {
        blocks: showsMissing(ctx) ? [heading('Viewpoint selection'), text('No viewpoint saved yet.', 'run')] : [],
        toComplete: ['Viewpoint selection: save a viewpoint'],
      }
    const without = vps.filter((vp) => !blank(vp.review?.selectionReason)).map((vp) => vp.name)
    // Established or supplemental, as the references' Table 3 says, only once the reviewer has recorded one.
    const standing = vps.some((vp) => blank(vp.review?.standing))
    return {
      blocks: [
        heading('Viewpoint selection'),
        text(
          'Viewpoints were chosen where the public sees the landform most: travel routes, communities and places people stop. Each is listed with the direction it looks and why it was chosen.',
          'fixed',
        ),
        {
          kind: 'table',
          // The elevation only where a view kept one (its framed camera, its pose or a surveyed eye).
          ...withoutBlankColumns(
            [
              'Viewpoint',
              ...(standing ? ['Established or supplemental'] : []),
              'View direction',
              'Location (lat, long)',
              'Elevation',
              'Comments',
            ],
            vps.map((vp, i) => [
              `${columnName(vp, i)}: ${vp.name}`,
              ...(standing ? [blank(vp.review?.standing) ?? ''] : []),
              viewDirection(vp),
              latLng(vp),
              eyeElevation(vp),
              blank(vp.review?.selectionReason) ?? '',
            ]),
            ['Elevation'],
          ),
          note: 'Places and directions are the run’s; comments are the reviewer’s (the view’s record).',
          source: 'run',
        },
      ],
      toComplete: without.length ? [`Why each viewpoint was chosen: ${andList(without)}`] : [],
    }
  },
}

// ------------------------------------------------------------------ summary form

/**
 * The VIA summary form with a column per viewpoint: the assessment and the viewpoint, the basic definition by eye,
 * the visual design factors with their scores, the percent alteration before and after the design adjustment, the
 * summary questions and the final rating.
 */
const summaryForm: ReportPart = {
  id: 'four-panel-summary-form',
  title: 'VIA summary form',
  sources: ['28', '29'],
  build: (ctx) => {
    const w = phaseWords(ctx)
    const vps = ctx.facts.viewpoints
    const objective = objectiveOf(ctx)
    const columns = ['', ...vps.map((vp, i) => `${columnName(vp, i)}: ${vp.name}`)]
    const judgements = vps.map((vp) => viewAssessment(ctx, vp))
    const row = (label: string, value: (vp: DocumentViewpoint, i: number) => string) => [
      label,
      ...vps.map((vp, i) => value(vp, i)),
    ]
    const toComplete: string[] = []

    // Assessment information: the same for every column.
    const years = [...new Set(ctx.blocks.map((b) => b.plannedHarvestYear).filter((y): y is number => !!y))]
    const area = ctx.blocks.reduce((sum, b) => sum + b.areaHa, 0)
    const assessmentRows: FieldRow[] = [
      field('Client or licensee', blank(ctx.office.licensee), 'scene'),
      field('Natural resource district', blank(ctx.office.district), 'scene'),
      field('Licence', blank(ctx.office.licence), 'scene'),
      field('Cutting permit', blank(ctx.office.cuttingPermit), 'scene'),
      field('Cutblocks', ctx.blocks.length ? ctx.blocks.map((b) => b.name).join(', ') : null, 'scene'),
      field(w.year, years.length ? years.join(', ') : null, 'scene'),
      field(w.area, ctx.blocks.length ? `${area.toFixed(1)} ha` : null, 'scene'),
    ]
    for (const rowOf of assessmentRows) if (rowOf.value === null) toComplete.push(`Summary form: ${rowOf.label}`)

    const viewpointRows = [
      row('VLI polygon', (vp) => vp.inventory?.vsu ?? ''),
      row('EVQO', (vp) => vp.objective ?? vp.inventory?.vqo ?? ''),
      row('BC Albers X', (vp) => albersOf(vp).x),
      row('BC Albers Y', (vp) => albersOf(vp).y),
      row('Elevation', (vp) => eyeElevation(vp)),
      row('Viewing distance', (vp) => {
        const d = resolved(ctx, vp.name)?.distance
        return d ? `${d.km} km (${d.term})` : ''
      }),
      row('View direction', (vp) => viewDirection(vp)),
      row('Viewpoint type (1–5)', typeLabel),
      row('Viewing duration', (vp) => vp.review?.duration ?? ''),
      // An elevation no view kept is left out rather than printed empty in every column.
    ].filter((cells) => cells[0] !== 'Elevation' || cells.slice(1).some((cell) => cell !== ''))

    const termOf = (terms: ReadonlyArray<{ id: string; label: string }>, id: string | null | undefined) =>
      terms.find((term) => term.id === id)?.label ?? ''
    const ocularRows = [
      row('Ease of visibility', (vp) => termOf(VISIBLENESS_TERMS, judgedOcular(vp, ctx)?.visibleness)),
      row('Scale', (vp) => termOf(SCALE_TERMS, judgedOcular(vp, ctx)?.scale)),
      row('Existing alteration design', (vp) => vp.review?.design ?? ''),
      row(w.design, (vp) => termOf(SHAPE_TERMS, judgedOcular(vp, ctx)?.shape)),
      row('Category by eye', (_, i) => {
        const code = ocularCode(judgements[i])
        return code ? CLASS_NAMES[code] : ''
      }),
    ]

    // Visual design: roads, the six elements and retention, each with its score, so Y adds up down the column.
    const designRows = [
      row('Road visibility (Table 4)', (_, i) => {
        const roads = judgements[i]?.roads
        if (roads === null || roads === undefined) return ''
        return `${ROADS_VISIBILITY.find((entry) => entry.value === roads)?.label ?? roads} (${signed(roads)})`
      }),
      ...DESIGN_ELEMENTS.map((element) =>
        row(`${element.label} (Table 3)`, (_, i) => {
          const rating = judgements[i]?.design[element.id]?.rating
          return rating === null || rating === undefined ? '' : `${RATING_WORD[rating]} (${signed(rating)})`
        }),
      ),
      row('Tree retention (Table 5)', (_, i) => {
        const factor = judgements[i]?.retentionFactor
        return factor === null || factor === undefined ? '' : signed(factor)
      }),
      row('Design score, Y', (_, i) => {
        const y = judgements[i]?.y
        return y === null || y === undefined ? '' : signed(y)
      }),
    ]

    const percentRows = [
      row('Percent alteration, perspective view (X)', (vp) => {
        const printed = resolved(ctx, vp.name)?.printed
        return printed ? `${printed.percent}%` : ''
      }),
      row('Design multiplier, 1 + 0.14 Y', (_, i) => {
        const y = judgements[i]?.y
        return y === null || y === undefined ? '' : (1 + 0.14 * y).toFixed(2)
      }),
      row('Adjusted percent alteration, X (1 + 0.14 Y)', (_, i) => pct(judgements[i]?.adjusted?.percent)),
      row('Category on the numbers (Table 2)', (vp, i) => {
        const adjusted = judgements[i]?.adjusted
        const code = adjusted?.classId ? CLASS_CODES_BY_ID[adjusted.classId] : figureClass(ctx, vp)
        return code ? CLASS_NAMES[code] : ''
      }),
    ]

    // The three summary questions, then the rating and the overall answer.
    const definitionMet = vps.map((_, i) => within(ocularCode(judgements[i]), objective))
    const numbersMet = vps.map((vp, i) => {
      const adjusted = judgements[i]?.adjusted
      return within(adjusted?.classId ? CLASS_CODES_BY_ID[adjusted.classId] : figureClass(ctx, vp), objective)
    })
    const designGood = vps.map((_, i) => {
      const total = judgements[i]?.designTotal
      return total === null || total === undefined ? null : total <= 0
    })
    const ratings = judgements.map((j) => j?.rating?.id ?? null)
    const summaryRows = [
      row('Does it achieve the basic definition of the EVQO?', (_, i) => yesNo(definitionMet[i])),
      row('Have visual design principles been applied?', (_, i) => yesNo(designGood[i])),
      row('Is it within the numerical range of the EVQO?', (_, i) => yesNo(numbersMet[i])),
      row('Final VQO rating (1–5)', (_, i) => {
        const id = ratings[i]
        return id ? `${RATING_SCALE.indexOf(id) + 1}: ${VIA_RATINGS[id].label}` : ''
      }),
    ]
    const all = ratings.every((id) => id !== null)
    const meetsAll = all ? ratings.every((id) => id === 'well-met' || id === 'met') : null
    const unrated = vps.filter((_, i) => !ratings[i]).map((vp) => vp.name)
    if (unrated.length) toComplete.push(`Summary form, final rating (step 4): ${andList(unrated)}`)

    const table = (
      title: string,
      rows: string[][],
      source: 'run' | 'reviewer' | 'scene',
      note?: string,
    ): ReportBlock => ({
      kind: 'table',
      title,
      columns,
      rows,
      ...(note ? { note } : {}),
      source,
    })
    const blocks: ReportBlock[] = [heading('VIA summary form'), fields(assessmentRows, 'Assessment information')]
    if (vps.length) {
      blocks.push(
        table('Viewpoint information', viewpointRows, 'run'),
        table(
          'Assessing the basic VQO definition',
          ocularRows,
          'reviewer',
          'Terms by eye are the reviewer’s, each view’s group’s step 4.',
        ),
        table(
          'Assessing visual design',
          designRows,
          'reviewer',
          'Good −1, Moderate 0, Poor +1; road visibility 0 to 3; tree retention 0, −1 or −2. Y is their sum; distance is measured where the reviewer gave none.',
        ),
        table(
          'Percent alteration',
          percentRows,
          'run',
          'X is the run’s figure on the format’s rule; the adjustment multiplies it by 1 + 0.14 Y (handbook 3.4.3).',
        ),
        table(
          'VIA summary',
          summaryRows,
          'reviewer',
          'Ratings: 1 well met, 2 met, 3 inconclusive, 4 not met, 5 clearly not met (handbook Table 7).',
        ),
      )
    } else toComplete.push('Summary form: save a viewpoint')
    blocks.push(
      fields([
        field(
          `Given the three criteria, does ${w.proposal} meet the established VQO from all the selected viewpoints?`,
          yesNo(meetsAll) || null,
          'reviewer',
        ),
      ]),
    )
    return { blocks, toComplete }
  },
}

// ------------------------------------------------------------------ sign-off

/** Two signatories: who made the maps and renders, and the professional who signs the assessment. */
const signOffMapping: ReportPart = {
  id: 'sign-off-mapping',
  title: 'Sign-off, assessment and mapping',
  sources: ['28', '29'],
  build: (ctx) => {
    const preparer = blank(ctx.office.evaluator)
    const designation = blank(ctx.office.evaluatorDesignation)
    const mapper = blank(ctx.office.mapper)
    const mapperDesignation = blank(ctx.office.mapperDesignation)
    return {
      blocks: [
        heading('Sign-off'),
        {
          kind: 'table',
          columns: ['', 'Mapping and renders completed by', 'Assessment prepared by'],
          rows: [
            ['Name', mapper ?? '', preparer ?? ''],
            ['Professional designation and seal', mapperDesignation ?? '', designation ?? ''],
            ['Signature', '', ''],
            ['Date', '', ''],
          ],
          source: 'reviewer',
        },
      ],
      toComplete: [
        mapper
          ? 'Mapping and renders completed by: signature and date'
          : 'Mapping and renders completed by: name, signature and date (Save & export, VIA report, Report details)',
        ...(preparer ? [] : ['Assessment prepared by: name']),
        designation
          ? 'Assessment prepared by: seal, signature and date'
          : 'Assessment prepared by: designation, seal, signature and date',
      ],
    }
  },
}

// ------------------------------------------------------------------ the four-panel sheets

/** The facts down a sheet's side: the viewpoint, the camera, the objective and the disturbance. */
function sheetFacts(ctx: ReportContext, vp: DocumentViewpoint): FieldRow[] {
  const judgement = viewAssessment(ctx, vp)
  const printed = resolved(ctx, vp.name)?.printed ?? null
  const distance = resolved(ctx, vp.name)?.distance ?? null
  const areas = vp.areas
  const altered = areas ? areas.proposed + areas.nonVeg : null
  const rating = judgement?.rating?.id ?? null
  const objective = vp.objective ?? objectiveOf(ctx)
  const met = rating ? rating === 'well-met' || rating === 'met' : null
  const blocks = vp.blocks.filter((b) => b.status === 'visible' || b.status === 'possible glimpses')
  return [
    field('Viewpoint', latLng(vp) || null, 'run'),
    field('Elevation', eyeElevation(vp) || null, 'run'),
    field('Importance', blank(vp.review?.importance), 'reviewer'),
    field('Duration', blank(vp.review?.duration), 'reviewer'),
    field('Distance', distance ? `${distance.km} km (${distance.term})` : null, 'run'),
    field('Type', vp.review?.viewpointType ? String(vp.review.viewpointType) : null, 'reviewer'),
    field('View direction', viewDirection(vp) || null, 'run'),
    field('Field of view', vp.hfovDeg ? `${vp.hfovDeg.toFixed(0)}°` : null, 'run'),
    field('Focal length', vp.lensMm ? `${vp.lensMm.toFixed(0)} mm` : null, 'run'),
    field('EVQO', objective ? CLASS_NAMES[objective] : null, 'scene'),
    field('VQO met', yesNo(met) || null, 'reviewer'),
    field('Blocks seen', blocks.length ? blocks.map((b) => b.id).join(', ') : 'None', 'run'),
    field('Landform units', areas ? `${areas.landform} px` : null, 'run'),
    field('Existing disturbance', areas ? `${areas.nonVeg} px` : null, 'run'),
    field(harvested(ctx) ? 'Harvested' : 'Proposed', areas ? `${areas.proposed} px` : null, 'run'),
    field('Total disturbance', altered === null ? null : `${altered} px`, 'run'),
    field('Non-adjusted alteration', printed ? `${printed.percent}%` : null, 'run'),
    field('Final alteration', pct(judgement?.adjusted?.percent) || null, 'reviewer'),
  ]
}

/** A degree figure as the sheet prints it: whole degrees, a sign below level, or blank. */
const pitchText = (deg: number | null | undefined) =>
  deg === null || deg === undefined || !Number.isFinite(deg)
    ? ''
    : `${deg < 0 ? '−' : ''}${Math.abs(deg).toFixed(1)}° ${deg < 0 ? 'below' : 'above'} level`

/**
 * The view's distance as 28 to 30 print it, its zone and the zone's range on 05's foreground, midground and background
 * zones (`DISTANCE_SCALES.report05`: 1, 5 and 12 km), then the run's own distance: "Midground, 1.0–5.0 km (2.3 km)".
 */
export function viewDistanceText(km: number | null | undefined): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return ''
  const bands = DISTANCE_SCALES.report05.bands
  const at = Number(km.toFixed(1))
  const i = Math.max(
    0,
    bands.findIndex((band) => at < band.maxKm),
  )
  const band = bands[i] ?? bands[bands.length - 1]
  const low = i > 0 ? bands[i - 1].maxKm : 0
  const range = Number.isFinite(band.maxKm)
    ? `${low.toFixed(1)}–${band.maxKm.toFixed(1)} km`
    : `over ${low.toFixed(1)} km`
  return `${band.term}, ${range} (${at.toFixed(1)} km)`
}

/**
 * 28 to 30's sheet head for one viewpoint (`sheetFacts: 'reference'`): the title bar ("licensee - district : blocks",
 * "Viewpoint: name") and five boxed groups. Every value is the run's, the view's camera, the scene's or the reviewer's
 * step 4; a value nobody has given prints blank and is named in `missing`. Pixel counts are the render's class pass;
 * the non-adjusted and final alteration are the run's sightline figure (the handbook's X) and its step 4 adjustment,
 * and the pixel figure is its own row, so the two measures are never printed as one. Without a class pass the pixel
 * cells print blank. The disturbance table lists only the landform units the view's class pass counted (its own, then
 * each other landform it sees), never rows padded with zeros.
 */
export function sheetHead(ctx: ReportContext, vp: DocumentViewpoint): { head: SheetHead; missing: string[] } {
  const judgement = viewAssessment(ctx, vp)
  const printed = resolved(ctx, vp.name)?.printed ?? null
  const areas = vp.areas
  const rating = judgement?.rating?.id ?? null
  const objective = vp.objective ?? objectiveOf(ctx)
  const met = rating ? rating === 'well-met' || rating === 'met' : null
  const px = (value: number | undefined) => (areas && value !== undefined ? `${value} px` : null)
  const sightline = vp.sightlinePercent === null ? (vp.sightlineWithheld ?? null) : pct(vp.sightlinePercent) || null
  const rule = ctx.document.format.rule
  // The landform units the class pass counted: the view's own landform, then each other landform it sees.
  const units = [
    { landform: vp.landform, areas, percent: printed ? `${printed.percent}%` : '' },
    ...(vp.otherLandforms ?? []).map((entry) => {
      const result = alteration(rule, entry.areas)
      return { landform: entry.landform, areas: entry.areas, percent: result ? `${result.printed}%` : '' }
    }),
  ]
  const licensee = blank(ctx.office.licensee)
  const district = blank(ctx.office.district)
  const blockNames = ctx.blocks.map((b) => b.name).join(', ')
  const missing: string[] = []
  if (!licensee) missing.push('licensee (Save & export, VIA report, Report details)')
  if (!district) missing.push('natural resource district (Save & export, VIA report, Report details)')
  const titleParts = [[licensee, district].filter(Boolean).join(' - '), blockNames].filter(Boolean)
  const head: SheetHead = {
    title: titleParts.join(' : '),
    viewpoint: `Viewpoint: ${vp.n ?? vp.name}`,
    groups: [
      {
        title: 'Viewpoint',
        sideLabel: 'Viewpoint',
        rows: [
          field('Latitude', vp.lngLat ? vp.lngLat[1].toFixed(6) : null, 'run'),
          field('Longitude', vp.lngLat ? vp.lngLat[0].toFixed(6) : null, 'run'),
          // The ground's elevation; the eye's is the camera's, under Analysis Parameters.
          field('Elevation', eyeElevation({ elevationM: vp.groundElevationM }) || null, 'run'),
          field('Viewpoint Importance', blank(vp.review?.importance), 'reviewer'),
          field('View Duration', blank(vp.review?.duration), 'reviewer'),
          field('View Distance', viewDistanceText(vp.distanceKm) || null, 'run'),
          field('Viewpoint Type', vp.review?.viewpointType ? String(vp.review.viewpointType) : null, 'reviewer'),
        ],
      },
      {
        title: 'Analysis Parameters',
        rows: [
          field('View Direction', viewDirection(vp) || null, 'run'),
          field('Camera Elevation', eyeElevation(vp) || null, 'run'),
          field('Camera Pitch', pitchText(vp.pitchDeg) || null, 'run'),
          field('FOV', vp.hfovDeg ? `${vp.hfovDeg.toFixed(0)}°` : null, 'run'),
          field('Focal Length', vp.lensMm ? `${vp.lensMm.toFixed(0)} mm` : null, 'run'),
        ],
      },
      {
        title: 'Objective\\Outcome',
        rows: [
          field('EVQO', objective ? `${CLASS_NAMES[objective]} (${objective})` : null, 'scene'),
          field('VQO Met', yesNo(met) || null, 'reviewer'),
        ],
      },
      {
        title: 'Disturbance Details',
        table: {
          columns: ['Landform Units', 'Existing', harvested(ctx) ? 'Harvested' : 'Proposed', '%'],
          rows: units.map((unit) => [
            unit.landform,
            unit.areas ? String(unit.areas.nonVeg) : '',
            unit.areas ? String(unit.areas.proposed) : '',
            unit.areas ? unit.percent : '',
          ]),
          source: 'run',
        },
        note: areas
          ? `Render pixels of the class pass; % is the pixel figure, ${rule.formula}.`
          : 'No class pass for this view: no render pixels to count.',
      },
      {
        title: 'Analysis Summary',
        rows: [
          field('Existing Disturbance', px(areas?.nonVeg), 'run'),
          field(`${harvested(ctx) ? 'Harvested' : 'Proposed'} Disturbance`, px(areas?.proposed), 'run'),
          field('Total Disturbance', areas ? `${areas.nonVeg + areas.proposed} px` : null, 'run'),
          field('Landscape Total Units', px(areas?.landform), 'run'),
          field('Pixel Alteration', printed ? `${printed.percent}%` : null, 'run'),
          { ...field('Non-adjusted Alteration', sightline, 'run'), strong: true },
          { ...field('Final Alteration', pct(judgement?.adjusted?.percent) || null, 'reviewer'), strong: true },
        ],
        note: 'Non-adjusted is the run’s sightline figure (the assessment’s X); final is it adjusted in step 4.',
      },
    ],
  }
  // What a person still has to give: the reviewer's and the scene's blanks (a blank the run leaves is the run's to fill,
  // named too, so the sheet never prints an empty line nobody hears of).
  const blanks = head.groups.flatMap((group) =>
    (group.rows ?? []).filter((row) => row.value === null).map((row) => row.label),
  )
  if (blanks.length) missing.push(blanks.join(', '))
  return { head, missing }
}

/**
 * 28 to 30's VQO definitions table: each class, its code cell in the guide's colour (`CLASS_GUIDE_COLORS`), its
 * perspective-view range from the handbook's Table 2 (`table2Range`, never a copied number) and its definition, the
 * FPPR s. 1.1 wording `vqo.ts` holds. The reference's fourth column, the disturbance definition of its plan, has no
 * wording PGMaps holds, so it is left out rather than written.
 */
export function vqoDefinitions(): VqoDefinitions {
  const byCode = new Map(VISUAL_QUALITY_CLASSES.map((entry) => [entry.code, entry]))
  return {
    columns: ['Visual Quality Objective', 'Perspective View Percentage', 'Definition'],
    rows: CLASS_ORDER.map((code) => {
      const entry = byCode.get(code)!
      return {
        code: `${CLASS_NAMES[code]} (${code})`,
        color: CLASS_GUIDE_COLORS[code],
        cells: [table2Range(entry.id).label, entry.description],
      }
    }),
    footnote:
      'Numerical Assessment values are solely an indication of the blocks alteration percentage for the assessed landform and its VQO rating. Adherence to the VQO Polygon definitions is the ultimate deciding factor in determining if Developments meet Visual Quality Objectives.',
    source: 'fixed',
  }
}

/**
 * One 11 × 17 landscape sheet per viewpoint: the facts down the side, then the field photograph, the bare-earth
 * analysis (the view's analysis figure, the landform and blocks outlined on the ground), the render before harvest and
 * the render after harvest, two to a row. A view's analysis figure is the bare-earth panel; a field photograph's
 * render before harvest comes from `images.beforeRender`.
 */
const fourPanelSheets: ReportPart = {
  id: 'four-panel-sheets',
  title: 'Viewpoint sheets',
  sources: ['28', '29'],
  build: (ctx): PartOutput => {
    const w = phaseWords(ctx)
    const vps = ctx.facts.viewpoints
    if (!vps.length)
      return {
        blocks: showsMissing(ctx) ? [text('No saved viewpoint yet: save one in the road view.', 'run')] : [],
        toComplete: ['Viewpoint sheets: save a viewpoint'],
      }
    const toComplete: string[] = []
    const rendersBareEarth = ctx.recipeOptions?.bareEarth === 'render'
    const band = ctx.recipeOptions?.sheetFacts === 'band'
    const reference = ctx.recipeOptions?.sheetFacts === 'reference'
    const definitions = ctx.recipeOptions?.sheetDefinitions ? vqoDefinitions() : null
    const blocks = vps.flatMap((vp): ReportBlock[] => {
      const name = vp.name
      const before = ctx.images?.before?.[name] ?? null
      const photo: FigureSlot =
        before?.source === 'photo'
          ? beforeSlot(ctx, name, { photo: 'Photography', render: 'Photography' })
          : { label: 'Photography', figure: null, placeholder: `${name}: a field photograph lined up with the view` }
      // The bare-earth render with the trees off when the recipe asks for it (and Save & export drew it), else the
      // view's analysis figure; never one standing in for the other.
      const bareEarth: FigureSlot = rendersBareEarth
        ? {
            label: 'Rendering, bare earth',
            figure: ctx.images?.bareEarth?.[name] ?? null,
            placeholder: `${name}: the bare-earth render, drawn from the road view with its trees off`,
          }
        : {
            label: 'Rendering, bare earth',
            figure: ctx.figures.find((figure) => figure.view === name) ?? null,
            placeholder: `${name}: the analysis figure, the landform and blocks on bare ground; save the viewpoint`,
          }
      const rendered = before?.source === 'render' ? before : (ctx.images?.beforeRender?.[name] ?? null)
      const pre: FigureSlot = rendered
        ? { ...beforeSlot(ctx, name, { photo: w.before, render: w.before }), figure: rendered, note: undefined }
        : { label: w.before, figure: null, placeholder: `${name}: a render before harvest` }
      const post = afterSlot(ctx, name, w.after, 'all')
      if (!photo.figure) toComplete.push(`${name}: field photograph`)
      if (!bareEarth.figure)
        toComplete.push(
          rendersBareEarth
            ? `${name}: bare-earth render (open the road view, then build the report)`
            : `${name}: bare-earth analysis figure`,
        )
      if (!pre.figure) toComplete.push(`${name}: render before harvest`)
      if (!post.figure) toComplete.push(`${name}: render after harvest`)
      const slots = printedSlots(ctx, [photo, bareEarth, pre, post])
      if (!slots.length) return []
      const top = reference ? sheetHead(ctx, vp) : null
      if (top?.missing.length) toComplete.push(`${name}, sheet head: ${top.missing.join('; ')}`)
      return [
        {
          kind: 'figurePage',
          paper: 'tabloid',
          number: `Viewpoint: ${name}`,
          title: `${harvested(ctx) ? 'Post-harvest visual impact assessment' : 'Visual impact assessment'}: ${ctx.blocks.map((b) => b.name).join(', ') || 'blocks'}`,
          facts: sheetFacts(ctx, vp),
          side: [],
          main: slots,
          mainColumns: 2,
          ...(band ? { factsBand: true } : {}),
          ...(top ? { head: top.head } : {}),
          ...(definitions ? { definitions } : {}),
        },
      ]
    })
    return { blocks, toComplete }
  },
}

// ------------------------------------------------------------------ viewing details

/**
 * The viewing details printed beside the location map (28 to 30): each viewpoint's direction, field of view, lens,
 * eye elevation and distance to the blocks, all the run's.
 */
const viewingDetails: ReportPart = {
  id: 'viewing-details',
  title: 'Viewing details',
  sources: ['28', '29'],
  build: (ctx) => {
    const vps = ctx.facts.viewpoints
    if (!vps.length) return { blocks: [] }
    return {
      blocks: [
        {
          kind: 'table',
          title: 'Viewing details',
          // Every column is the run's or the view's camera: one no view fills is left out, never printed empty.
          ...withoutBlankColumns(
            ['Viewpoint', 'View direction', 'Field of view', 'Focal length', 'Elevation', 'Distance'],
            vps.map((vp, i) => {
              const distance = resolved(ctx, vp.name)?.distance ?? null
              return [
                `${columnName(vp, i)}: ${vp.name}`,
                viewDirection(vp),
                vp.hfovDeg ? `${vp.hfovDeg.toFixed(0)}°` : '',
                vp.lensMm ? `${vp.lensMm.toFixed(0)} mm` : '',
                eyeElevation(vp),
                distance ? `${distance.km} km (${distance.term})` : '',
              ]
            }),
            ['View direction', 'Field of view', 'Focal length', 'Elevation', 'Distance'],
          ),
          note: 'The view’s own camera and the run’s distance to the blocks; a focal length is the 35 mm equivalent.',
          source: 'run',
        },
      ],
    }
  },
}

// ------------------------------------------------------------------ the class table

/** The perspective-view ranges of each class, the objective marked: the side table every sheet refers to. */
const classRanges: ReportPart = {
  id: 'vqo-class-ranges',
  title: 'VQO classes and ranges',
  sources: ['28', '29'],
  build: (ctx) => {
    const objective = objectiveOf(ctx)
    const idOf = (code: ClassCode) =>
      Object.entries(CLASS_CODES_BY_ID).find(([, c]) => c === code)![0] as VisualQualityClassId
    return {
      blocks: [
        {
          kind: 'table',
          title: 'Visual quality classes, perspective view',
          columns: ['Class', 'Most probable % alteration (perspective)', 'Established objective'],
          rows: CLASS_ORDER.map((code) => [
            `${CLASS_NAMES[code]} (${code})`,
            table2Range(idOf(code)).label,
            code === objective ? 'Yes' : '',
          ]),
          note: 'Ranges are the 2022 handbook’s Table 2. A sheet’s figure is read on these ranges; the class by eye is the reviewer’s.',
          source: 'fixed',
        },
      ],
    }
  },
}

export const FOUR_PANEL_PARTS: readonly ReportPart[] = [
  declaration,
  viewingDuration,
  viewpointSelection,
  summaryForm,
  signOffMapping,
  fourPanelSheets,
  viewingDetails,
  classRanges,
]
