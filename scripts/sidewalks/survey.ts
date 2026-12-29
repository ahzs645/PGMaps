/**
 * Turns Prince George's 2017 sidewalk survey into the small file the sidewalk map uses.
 *
 *   npm run sidewalks:survey -- condition_assessment_survey_points.csv road_path_asset_summary.csv \
 *     scripts/sidewalks/survey/prince-george-2017.json
 *
 * The two tables are read out of the report (City of Prince George Pedestrian Network Study, Opus, March 2018).
 * Only the kind of thing, its place and the path's number are kept. What was left out, and why: docs/sidewalks.md.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseCsvRecords } from '../../src/lib/parseCsv'
import type { Finding, Survey } from '../../src/lib/sidewalks/types'
import { utm } from './ground'

const [points, summary, out] = process.argv.slice(2)
if (!out) throw new Error('Say the table of points, the table of paths, and the file to write.')
type Row = Record<string, string>
const rows = (file: string): Row[] => parseCsvRecords(readFileSync(file, 'utf8'))

const kindOf = ({ DistressCode, SurveyRatingNote, SurveyExtentNote, SurveyComments }: Row): Finding | null => {
  switch (DistressCode) {
    case 'O_Ramp':
      return SurveyComments.startsWith('Not Installed') ? 'noRamp' : 'poorRamp'
    case 'D_Crossfall':
    case 'T_Crossfall':
      return SurveyRatingNote.startsWith('<') ? null : 'crossSlope'
    case 'O_Obs':
      return SurveyExtentNote === 'OUT-OF-THE-WAY' ? null : 'blocked'
    case 'U_Trip':
    case 'U_Gap':
    case 'U_Grade':
      return 'urgent'
    case 'O_SW':
      return 'missing'
    default:
      return null
  }
}

const { inverse } = utm(10)
const survey: Survey = {
  source: 'City of Prince George Pedestrian Network Study',
  when: 'July and August 2017',
  walked: rows(summary).map(({ AssetID }) => AssetID),
  found: rows(points).flatMap((row) => {
    const kind = kindOf(row)
    const point = inverse([Number(row.E), Number(row.N)]).map((value) => Math.round(value * 1e6) / 1e6)
    return kind ? [{ kind, point: point as [number, number], walk: row.AssetID || null }] : []
  }),
}
const lines = survey.found.map((one) => `    ${JSON.stringify(one)}`).join(',\n')
const { found: _, ...head } = survey
writeFileSync(out, `${JSON.stringify(head).slice(0, -1)},"found":[\n${lines}\n]}\n`)
console.log(Object.entries(Object.groupBy(survey.found, ({ kind }) => kind)).map(([kind, all]) => [kind, all?.length]))
