/** Calibrated example figures. Unlike spatial inputs, these published summaries have no site coordinates. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { csvParse } from 'd3'
import { canvas } from '../../src/features/publication/research/art'
import { classSharePie } from '../../src/features/publication/research/inset'
import { pairedScatter, type RegressionPanel } from '../../src/features/publication/research/regression'
import { tomkinsFigure, TOMKINS_CAPTION } from './tomkins'

const dir = 'docs/examples/publication/studies'
const csv = async (name: string) => csvParse(await readFile(join(dir, name + '.csv'), 'utf8'))

export async function cao() {
  const rows = await csv('cao-figure1bc')
  const panels = JSON.parse(await readFile(join(dir, 'cao-figure1bc.json'), 'utf8'))
  function panel(id: 'b' | 'c'): RegressionPanel {
    const points = rows
      .filter((row) => row.panel === id)
      .map((row) => ({ x: +row.x, y: +row.delta_t_k, color: row.colour }))
    if (points.length !== 39) throw Error('Expected 39 points in each city panel.')
    return {
      name: id === 'b' ? 'Population' : 'ΔAOD',
      points,
      bounds: panels[id].limits,
      published: {
        line: panels[id].line_endpoints,
        annotation:
          id === 'b'
            ? ['y = −13.41(±5.44)+(2.5±0.83) x', 'r = 0.23   p = 0.17']
            : ['y = 2.60(±0.23)+(14.57±4.39) x', 'r = 0.43   p < 0.01'],
      },
    }
  }
  const credit =
    'Cao et al. (2016), Nature Communications 7, 12509, Fig. 1b–c. © The Authors 2016, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ • https://doi.org/10.1038/ncomms12509'
  const note =
    'Nighttime surface urban heat islands in 39 mainland Chinese cities, 2003–2013. The two panels use different predictors. Black marks cities below 3 million people, blue 3–7 million and red above 7 million. Mark positions and line endpoints digitized from the published vectors. Annotations transcribed. Substitute typeface.'
  const figure = pairedScatter([panel('b'), panel('c')], 'ΔT (K)', 'Nighttime urban heat islands', credit, {
    limits: [0, 6],
    note,
  })
  return { ...figure, note: note + ' ' + credit }
}

export async function tomkins() {
  const [weekly, day, night, events] = await Promise.all(
    ['weekly', 'day-histogram', 'night-histogram', 'events'].map((name) => csv('tomkins-figure4-' + name)),
  )
  return { ...tomkinsFigure(weekly, day, night, events), note: TOMKINS_CAPTION }
}

export function dai() {
  const shares = [
    { label: 'Very Low', value: 57.55 },
    { label: 'Low', value: 17.25 },
    { label: 'Moderate', value: 10.37 },
    { label: 'High', value: 14.83 },
  ]
  const note =
    'Area percentages from Dai et al. (2023), Remote Sensing 15, 596, Fig. 9. © The Authors, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ • https://doi.org/10.3390/rs15030596. Vector reconstruction with the published numbers and substitute typeface.'
  return canvas(
    'susceptibility',
    'Landslide susceptibility by area',
    'Dai et al. (2023)',
    note,
    44.1854,
    835,
    820,
    classSharePie(shares),
    { shares },
  )
}
