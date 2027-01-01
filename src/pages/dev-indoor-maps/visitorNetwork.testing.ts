/**
 * The packaged visitor's own route worker, directory and directions, run in a test from the package this page is
 * pinned to. The steps are written by `routeSteps.ts`, which `routeSteps.test.ts` holds to the visitor's.
 */
import { readFileSync } from 'node:fs'
import { selectIndoorJourney } from '@pgmaps/geo-toolkit/indoor'
import { strFromU8, unzipSync } from 'fflate'
import { shellHash } from './alignment'
import type { Floor, Place, Visitor } from './campus'
import type { CampusMapData } from './campusJourney'
import proposal from './entrances.json'
import { floorOf, planOf, readGraph } from './routeGraph'
import { writeSteps, type RoutePath } from './routeSteps'
import type { RouteWorker } from './ruledRoute'
import { createWalking } from './walking'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const [text] = Object.values(
  unzipSync(new Uint8Array(readFileSync(new URL('../../../scripts/indoor-maps/visitor.zip', import.meta.url))), {
    filter: (file) => /route\.worker-[\w-]+\.js$/.test(file.name),
  }),
).map((bytes) => strFromU8(bytes))
type Answer = { path: RoutePath } | { error: string }
const loaded = new Map<string, (input: object) => Answer>()
/** A worker's text as a function, kept while the same text is asked again. */
function ask(source: string, input: object): Answer {
  let answer = loaded.get(source)
  if (!answer) {
    let listen: (event: { data: object }) => void = () => {}
    let said: Answer = { error: 'No answer' }
    new Function('globalThis', source)({
      addEventListener: (_: string, listener: typeof listen) => (listen = listener),
      postMessage: (data: Answer) => (said = data),
    })
    answer = (data) => {
      listen({ data })
      return said
    }
    if (loaded.size > 8) loaded.clear()
    loaded.set(source, answer)
  }
  return answer(input)
}

export const graph = readGraph(text)
export const worker: RouteWorker = { url: '', text, graph, run: async (source, input) => ask(source, input) }
/** The original visitor still answers, but starting a copy with the local rules failed. */
export const failedWorker: RouteWorker = {
  ...worker,
  run: async () => {
    throw Error('Worker failed')
  },
}
const places = graph.places
  .filter((p) => p.d.length)
  .map(({ key, n }): Place => {
    const [vertex] = graph.places.find((p) => p.key === key)!.d
    const [x, y] = graph.v[vertex]
    return { key, name: n, description: '', floor: floorOf(graph, vertex), local: planOf([x, -y]) }
  })
const byKey = new Map(places.map((p) => [p.key, p]))
export const pick = (number: string, floor: Floor) => places.find((p) => p.name === number && p.floor === floor)
export function room(number: string): Place {
  const place = places.find((p) => p.name === number)
  if (!place) throw Error('No such room: ' + number)
  return place
}
export const view: Pick<Visitor, 'directions'> = {
  async directions(from, to, mode) {
    const answer = ask(text, { from, to, mode, closed: [], avoidSills: false })
    if ('error' in answer) throw Error(answer.error)
    const { path } = answer
    return {
      line: path.edges.flatMap((e, i) => e.pointsFeet.slice(i ? 1 : 0)).map(planOf),
      metres: path.metres,
      warnings: path.warnings,
      steps: writeSteps(path, byKey.get(from)!.name, byKey.get(to)!.name),
      show() {},
    }
  },
}
export const campus = {
  network: createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json')),
  outlineHash: shellHash,
  manifest: { schemaVersion: 1, id: 'unbc', revision: proposal.graph, outline: shellHash },
  directory: { pick, get: (key: string) => byKey.get(key) },
  selectIndoorJourney,
} as unknown as CampusMapData
