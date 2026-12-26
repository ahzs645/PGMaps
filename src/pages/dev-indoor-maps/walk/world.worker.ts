/** Builds the outdoors away from the page, so that it can still be used meanwhile. */
import approachesUrl from '../approaches.json?url'
import * as materials from '../buildingMaterials'
import closedUrl from '../closed-areas.json?url'
import curbsUrl from '../campus-curbs.json?url'
import gradeUrl from '../campus-grade.bin?url'
import groundUrl from '../campus-ground.bin?url'
import marksUrl from '../campus-marks.json?url'
import { readMarks } from '../campusMarks'
import pathsUrl from '../campus-paths.json?url'
import roadsUrl from '../campus-roads.json?url'
import { checkAreas } from '../campusRules'
import { isFenced } from '../fencePieces'
import trailsUrl from '../trails.json?url'
import treesUrl from '../campus-trees.json?url'
import pavingUrl from '../campus-paving.json?url'
import siteUrl from '../campus-site.json?url'
import { createWalking } from '../walking'
import { buffersOf, buildWorld, type World } from './world'

const read = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw Error(`HTTP ${response.status}`)
  return response
}
const json = (url: string) => read(url).then((response) => response.json())
const bytes = (url: string) => read(url).then(async (response) => new Uint8Array(await response.arrayBuffer()))

export type WorldAnswer = { world: World } | { error: string }
const answer = (message: WorldAnswer, hand: ArrayBuffer[] = []) => postMessage(message, { transfer: hand })

async function build(engine: boolean) {
  const [survey, grade, shapes, trails, paths, approaches, marks, areas, curbs, trees, paving, site] =
    await Promise.all([
      bytes(groundUrl),
      bytes(gradeUrl),
      ...[
        roadsUrl,
        trailsUrl,
        pathsUrl,
        approachesUrl,
        marksUrl,
        closedUrl,
        curbsUrl,
        treesUrl,
        pavingUrl,
        siteUrl,
      ].map(json),
    ])
  const world = buildWorld(
    {
      survey,
      grade,
      shapes,
      network: createWalking(trails, paths, approaches),
      materials,
      marks: readMarks(marks),
      fences: checkAreas(areas).items.filter(isFenced),
      curbs,
      trees,
      paving,
      site,
    },
    { engine },
  )
  answer({ world }, buffersOf(world))
}
onmessage = ({ data }: MessageEvent<{ engine: boolean }>) => {
  build(data.engine).catch((error: unknown) =>
    answer({ error: error instanceof Error ? error.message : String(error) }),
  )
}
