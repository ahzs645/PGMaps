import type { Analysis } from '../analysis'
import { STUDIES } from '../designs'
import { cells, clusters, density, type AtlasReference } from './atlas'
import { coordinates, ranks } from './distributions'
import { plate, type PlateMedia } from './plate'
import { seasonal } from './seasonal'
import { corridor } from './corridor'
import { regression } from './regression'
import { susceptibility } from './susceptibility'
import type { Relief } from './relief'

export function studyFigure(a: Analysis, relief?: Relief, reference?: AtlasReference, media?: PlateMedia) {
  const { design } = a.options
  if (design === 'map') return
  const renderers = {
    seasonal,
    corridor,
    plate: () => plate(a, media, relief),
    coordinates,
    clusters,
    ranks,
    regression,
    susceptibility: () => susceptibility(a, relief),
    cells: () => cells(a, reference),
    density: () => density(a, reference),
  }
  const illustration = renderers[design](a)
  const { citation, doi } = STUDIES[design]
  const end = (value: string) => (/[.?!。？！]$/.test(value) ? value : value + '.')
  const attribution = `${illustration.note} Source: ${end(a.options.credit)}${a.provenance.context ? ' Context: ' + end(a.provenance.context.credit) : ''} Style: ${citation}, https://doi.org/${doi}.`
  return { ...illustration, citation, doi, attribution }
}
