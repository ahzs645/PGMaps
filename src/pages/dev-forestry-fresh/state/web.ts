import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'

import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import type { TreeCase } from '../trees/replay'
import type { TerrainData } from '../terrain/Terrain'
import type { HistoryData } from '../history/History'
import type { MillData } from '../regional/Mills'
import type { CrewData } from '../regional/Crews'
import type { Project } from '../Projects'
import q from '../data/trees-q.json?url'
import pg from '../data/trees-pg.json?url'
import terrain from '../data/terrain.json?url'
import crews from '../data/crews.json?url'
import mills from '../data/mills.json?url'
import history from '../data/history.json?url'
import projects from '../data/projects.json?url'

// Each immutable snapshot has its own read. Changing a marking rule never
// fetches a second copy and a slower request cannot replace another site.
function snapshot<T>(name: string, url: string) {
  return toolRuntime
    .atom(Effect.flatMap(DataFiles, (files) => Effect.tryPromise((signal) => files.json<T>(url, signal))))
    .pipe(Atom.keepAlive, Atom.withLabel('fresh:' + name))
}

export const examples = {
  q: snapshot<TreeCase>('quesnel', q),
  pg: snapshot<TreeCase>('prince-george', pg),
  terrain: snapshot<TerrainData>('terrain', terrain),
  crews: snapshot<CrewData>('crews', crews),
  mills: snapshot<MillData>('mills', mills),
  history: snapshot<HistoryData>('history', history),
  projects: snapshot<Project[]>('projects', projects),
}
