import { fetchGzipText } from '@/lib/fetchJson'
import { parseProject } from './project'
import dk045 from './streamExamples/dk045.road.gz?url'
import marvin from './streamExamples/marvin.road.gz?url'
import publicLines from './streamExamples/public.road.gz?url'
import prince from './streamExamples/prince.road.gz?url'

import graham from './streamExamples/graham.road.gz?url'
const assets = { graham, dk045, marvin, public: publicLines, prince }
export type ExampleName = keyof typeof assets
export async function exampleText(key: ExampleName, signal?: AbortSignal) {
  return fetchGzipText(new URL(assets[key], location.href).href, signal)
}
export async function openRoadExample(params: URLSearchParams, signal: AbortSignal) {
  const key = params.get('watershed')
  if (!key || !Object.prototype.hasOwnProperty.call(assets, key)) throw Error('Unknown watershed example.')
  const project = parseProject(await exampleText(key as ExampleName, signal))
  const selected = params.get('alignment')
  if (selected && project.alignments.some((a) => a.id === selected)) project.activeAlignmentId = selected
  const area = Number(params.get('threshold'))
  if (key === 'marvin' && project.drainage && [0.5, 1, 2, 5].includes(area))
    project.drainage.settings.streamThresholdHa = area
  return project
}
