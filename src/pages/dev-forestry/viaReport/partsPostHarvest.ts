/**
 * Report parts only a post-harvest check prints (`four-panel-post-harvest` recipe, 30): the baseline, the assessment
 * made before harvest that this one checks, with this report's viewpoints set beside that one's; and the harvest's
 * completion with the dates the field photographs were taken. The rest of the report is the four-panel parts
 * (`partsFourPanel.ts`) in their harvested wording.
 *
 * Nothing here is invented: the earlier assessment is the office's historical reference (`referenceDocument`), the
 * harvest year and area the scene's blocks, a photograph's date the one it carried. What only the reviewer knows is
 * the reviewer's record: what changed since the earlier assessment, when harvesting ended, who confirmed it and where
 * the harvested shapes came from (office fields, Save & export's *Report details*, `reportDetails.ts`), and each
 * view's earlier viewpoint (its record's *Against an earlier assessment*). A blank one prints blank and is listed to
 * complete. Structure only, never branding. Registered in `registry.ts`. No DOM or network access.
 */
import { andList } from '../viaDocument/resolve'
import { field, fields, heading, text, type FieldRow, type ReportBlock } from './model'
import { blank, proposedBlocks, showsMissing, viewDirection, type ReportPart } from './parts'
import { photoDate } from './partsFigures'
import { columnName, latLng } from './partsFourPanel'

const rowsMissing = (rows: readonly FieldRow[], prefix: string) =>
  rows.filter((row) => row.value === null).map((row) => `${prefix}: ${row.label.toLowerCase()}`)

// ------------------------------------------------------------------ baseline

/**
 * The baseline: the assessment made before harvest that this report checks, what has changed in the blocks since,
 * and this report's viewpoints beside that assessment's. The earlier viewpoints and the comparison are the
 * reviewer's, read from the earlier report: PGMaps does not hold them, so they print blank until given.
 */
const baselineAssessment: ReportPart = {
  id: 'baseline-assessment',
  title: 'Baseline assessment',
  sources: ['30'],
  build: (ctx) => {
    const earlier = blank(ctx.office.referenceDocument)
    const vps = ctx.facts.viewpoints
    const changes = blank(ctx.office.baselineChanges)
    const rows = [
      field('Earlier assessment, before harvest', earlier, 'scene'),
      field('Changes to the blocks since the earlier assessment', changes, 'reviewer'),
    ]
    const blocks: ReportBlock[] = [
      heading('Baseline assessment'),
      text(
        'This report checks the blocks as harvested against the assessment made of them before harvest, the baseline. That assessment rated the blocks as planned; this one rates the ground as it now stands. Each of this report’s viewpoints is set beside the earlier assessment’s nearest one.',
        'fixed',
      ),
      fields(rows),
    ]
    const toComplete = [
      ...(earlier
        ? []
        : ['Baseline: the earlier assessment, before harvest (Save & export, VIA report, Report details)']),
      ...(changes ? [] : ['Baseline: changes to the blocks since the earlier assessment, or none (Report details)']),
    ]
    if (vps.length) {
      blocks.push({
        kind: 'table',
        title: 'Viewpoints beside the earlier assessment’s',
        columns: [
          'Viewpoint',
          'View direction',
          'Location (lat, long)',
          'Earlier viewpoint',
          'Same general place and view?',
        ],
        rows: vps.map((vp, i) => [
          `${columnName(vp, i)}: ${vp.name}`,
          viewDirection(vp),
          latLng(vp),
          blank(vp.review?.earlierViewpoint) ?? '',
          blank(vp.review?.sameAsEarlier) ?? '',
        ]),
        note: 'Places and directions are the run’s; the earlier viewpoints and the comparison are the reviewer’s, read from the earlier assessment.',
        source: 'reviewer',
      })
      const unmatched = vps
        .filter((vp) => !blank(vp.review?.earlierViewpoint) || !blank(vp.review?.sameAsEarlier))
        .map((vp) => vp.name)
      if (unmatched.length)
        toComplete.push(
          `Baseline: the earlier assessment’s viewpoint nearest ${unmatched.length > 1 ? 'each of ' : ''}${andList(unmatched)}, and whether it shows the same view (the view’s row, Record, Against an earlier assessment)`,
        )
    } else {
      if (showsMissing(ctx)) blocks.push(text('No viewpoint saved yet.', 'run'))
      toComplete.push('Baseline: save a viewpoint to set beside the earlier assessment’s')
    }
    return { blocks, toComplete }
  },
}

// ------------------------------------------------------------------ harvest completion

/**
 * That the harvest is complete before the field photographs were taken: the blocks, their harvest year and mapped area
 * (the scene's), when harvesting ended, who confirmed it and where the harvested shapes came from (the reviewer's),
 * and each viewpoint's photograph with the date it carried.
 */
const harvestConfirmation: ReportPart = {
  id: 'harvest-confirmation',
  title: 'Harvest completion',
  sources: ['30'],
  build: (ctx) => {
    const harvestedBlocks = proposedBlocks(ctx)
    const years = [...new Set(harvestedBlocks.map((b) => b.plannedHarvestYear).filter((y): y is number => !!y))].sort(
      (a, b) => a - b,
    )
    const area = harvestedBlocks.reduce((sum, b) => sum + b.areaHa, 0)
    const rows = [
      field('Blocks harvested', harvestedBlocks.length ? harvestedBlocks.map((b) => b.name).join(', ') : null, 'scene'),
      field('Harvest year', years.length ? years.join(', ') : null, 'scene'),
      field('Harvested area, as mapped', harvestedBlocks.length ? `${area.toFixed(1)} ha` : null, 'scene'),
      field('Date harvesting was completed', blank(ctx.office.harvestCompletedOn), 'reviewer'),
      field('Completion confirmed by', blank(ctx.office.harvestConfirmedBy), 'reviewer'),
      field('Source of the harvested block shapes', blank(ctx.office.harvestShapeSource), 'reviewer'),
    ]
    const toComplete = rowsMissing(rows, 'Harvest')

    // Each viewpoint's picture before the renders: a field photograph with the date it carried, or a render only.
    const vps = ctx.facts.viewpoints
    const dates: string[] = []
    const photoRows = vps.map((vp, i) => {
      const before = ctx.images?.before?.[vp.name] ?? null
      const label = `${columnName(vp, i)}: ${vp.name}`
      if (before?.source !== 'photo') {
        toComplete.push(`${vp.name}: field photograph taken after harvest`)
        return [label, before ? 'None: render only' : 'None yet', '']
      }
      const takenOn = photoDate(before.takenOn)
      if (takenOn) dates.push(takenOn)
      else toComplete.push(`${vp.name}: the date the photograph was taken`)
      return [label, 'Field photograph', takenOn ?? '']
    })
    const unique = [...new Set(dates)]

    const blocks: ReportBlock[] = [
      heading('Harvest completion', 3),
      text(
        'A post-harvest check reads the ground once harvesting is complete, from photographs taken after it ended and blocks drawn in the shapes harvested. The fields below say when harvesting was completed, who confirmed it and where the shapes came from.',
        'fixed',
      ),
      fields(rows),
    ]
    if (vps.length)
      blocks.push(
        {
          kind: 'table',
          title: 'Field photographs',
          columns: ['Viewpoint', 'Picture', 'Taken on'],
          rows: photoRows,
          note: 'A photograph’s date is the one it carried (the camera’s clock); none is assumed.',
          source: 'run',
        },
        ...(unique.length ? [text(`The field photographs were taken on ${andList(unique)}.`, 'run')] : []),
      )
    return { blocks, toComplete }
  },
}

export const POST_HARVEST_PARTS: readonly ReportPart[] = [baselineAssessment, harvestConfirmation]
