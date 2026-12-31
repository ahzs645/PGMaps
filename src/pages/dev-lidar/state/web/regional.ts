/** A folder is held only by this LiDAR visit. A candidate block never replaces the current cloud until its header passes. */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { blockAvailable, readRegion, regionalPoint, type Region, type RegionSource } from '../../imports/regional'
import { errorText, type PointSource } from '../../imports/types'
import { timedRead } from '../reads'

export interface RegionView {
  region: Region
  selected: string
  visible: boolean
  /** Distinguishes successive selections of the same folder for privacy controls. */
  id: string
}
export const regionViewAtom = Atom.make<RegionView | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('lidar:region-view'),
)
type RegionAsk =
  | { kind: 'index'; source: RegionSource; opened: () => void }
  | { kind: 'block'; view: RegionView; opened: (source: PointSource) => void }
const limits = {
  timeoutMs: 30000,
  timedOut: 'The regional LiDAR read timed out. Check access and retry.',
  failed: errorText,
}

export const regionRunAtom = toolRuntime
  .fn((ask: RegionAsk, get) =>
    Effect.gen(function* () {
      if (ask.kind === 'index') {
        const region = yield* timedRead((fetch, signal) => readRegion(ask.source, fetch, signal), limits)
        const available = region.index.files.filter((b) => blockAvailable(region, b))
        const largest = available.reduce((a, b) => (a.points >= b.points ? a : b))
        get.set(regionViewAtom, { region, selected: largest.file, visible: true, id: crypto.randomUUID() })
        ask.opened()
      } else {
        const source = yield* timedRead(
          (fetch, signal) => regionalPoint(ask.view.region, ask.view.selected, fetch, signal),
          limits,
        )
        ask.opened(source)
      }
    }),
  )
  .pipe(Atom.withLabel('lidar:region-read'))
