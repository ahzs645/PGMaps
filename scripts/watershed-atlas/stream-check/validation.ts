import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { passageComponents, screenStream } from '../../../src/lib/watershed/streamScreen'
import { EMPTY_STREAM_ASSESSMENT } from '../../../src/lib/watershed/streamClass'
const [input, out] = process.argv.slice(2)
const get = (name: string) => JSON.parse(readFileSync(join(input, name + '.json'), 'utf8'))
const write = (name: string, data: unknown) => writeFileSync(join(out, name + '.json'), JSON.stringify(data, null, 2))
const rows: Record<string, number | string | null>[] = get('structures')
const pipes = rows
  .filter((r) => r.CROSSING_TYPE_CODE === 'CBS' && r.CROSSING_SUBTYPE_CODE === 'ROUND')
  .map((r) => {
    const value = (key: string) => (typeof r[key] === 'number' ? r[key] : null)
    const diameter = value('DIAMETER_OR_SPAN'),
      width = value('DOWNSTREAM_CHANNEL_WIDTH')
    const ratio = diameter && width && diameter > 0 && width > 0 ? width / diameter : null
    const calculated = passageComponents({
      slopePercent: value('CULVERT_SLOPE'),
      lengthM: value('LENGTH_OR_WIDTH'),
      outletDropM: value('OUTLET_DROP'),
      ratio,
    })
    const recorded = {
      width: value('STREAM_WIDTH_RATIO_SCORE'),
      length: value('CULVERT_LENGTH_SCORE'),
      slope: value('CULVERT_SLOPE_SCORE'),
      drop: value('OUTLET_DROP_SCORE'),
    }
    return {
      id: r.ASSESSMENT_ID,
      ratio,
      reportedRatio: value('STREAM_WIDTH_RATIO'),
      calculated,
      recorded,
      barrier: r.BARRIER_RESULT_CODE,
    }
  })
write('psc-pipes', pipes)
for (const key of ['width', 'slope', 'length', 'drop'] as const) {
  const paired = pipes.filter((r) => r.calculated[key] !== null && r.recorded[key] !== null)
  console.log(key, paired.filter((r) => r.calculated[key] === r.recorded[key]).length, paired.length)
}
if (existsSync(join(input, 'consultants.json'))) {
  const sample: {
    rows: { code: string; status: string; id: string; length: number; area: number }[]
    pipes: { id: string; diameter: number; width: number | null; ratio: number }[]
  } = get('consultants')
  const reaches = sample.rows.map((r) => {
    const excluded = ['NVC', 'NCD'].includes(r.code)
    const width = r.area && r.length ? r.area / r.length : null
    const reading = screenStream({
      assessment: {
        ...EMPTY_STREAM_ASSESSMENT,
        channelWidthM: width,
        widthBasis: 'source',
        importedClass: excluded ? r.code : undefined,
      },
    })
    const candidate =
      r.code === '-'
        ? null
        : r.status === 'Non-Fish-Bearing'
          ? reading.alternatives?.ifNeither
          : reading.alternatives?.ifFishOrWatershed
    return { ...r, width, candidate: candidate ?? null }
  })
  const culverts = sample.pipes.map((p) => {
    const screen = screenStream({
      assessment: { ...EMPTY_STREAM_ASSESSMENT, channelWidthM: p.width, widthBasis: 'field' },
      diameterM: p.diameter,
    })
    return { ...p, calculated: screen.widthRatio, band: screen.constriction }
  })
  console.log(
    'table',
    reaches.length,
    reaches.filter((r) => r.candidate).length,
    reaches.filter((r) => r.candidate === r.code).length,
    'pipes',
    culverts.length,
    culverts.filter((r) => r.calculated && Math.abs(r.calculated - r.ratio) <= 0.05 + 1e-9).length,
  )
  write('report-checks', { reaches, culverts })
}
