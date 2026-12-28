/** Makes the outdoors' lines for laying over a photo, once, away from the page. */
import curbsUrl from '../campus-curbs.json?url'
import gradeUrl from '../campus-grade.bin?url'
import groundUrl from '../campus-ground.bin?url'
import roadsUrl from '../campus-roads.json?url'
import { outdoorLines, type CampusLines } from './lines'
import { walkGround } from './outdoors'
import { buffersOf } from './world'

export type LinesAnswer = { lines: CampusLines } | { error: string }

const read = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw Error(`HTTP ${response.status}`)
  return response
}
const bytes = async (url: string) => new Uint8Array(await (await read(url)).arrayBuffer())
const json = async (url: string) => (await read(url)).json()

async function build() {
  const [survey, grade, shapes, curbs] = await Promise.all([
    bytes(groundUrl),
    bytes(gradeUrl),
    json(roadsUrl),
    json(curbsUrl),
  ])
  const lines = outdoorLines(walkGround({ survey, grade }), shapes, curbs)
  postMessage({ lines } satisfies LinesAnswer, { transfer: buffersOf(lines) })
}
onmessage = () => {
  build().catch((error: unknown) => {
    console.error(error)
    postMessage({ error: 'The lines could not be made.' } satisfies LinesAnswer)
  })
}
