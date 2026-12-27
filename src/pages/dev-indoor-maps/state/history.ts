import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import historyUrl from '../campus-history.json?url'
import planUrl from '../campus-plan.json?url'
import { readCampusHistory, type CampusHistory } from '../campusHistory'
import type { CampusSite } from '../campusSite'
import { readCampusPlan, type PlanFeature } from '../planLayers'
import { campusSiteAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('Unable to open the campus history.'))

export interface HistoryRead {
  history: CampusHistory
  site: CampusSite
  proposed: PlanFeature[]
  /** The lights, stairs and ramps that were not there yet in a year. */
  notStanding: (year: number) => ReadonlySet<string>
  /** The first year of anything else that stands at a place. */
  groundSince: (at: [number, number]) => number
  /** That of the lot or path that a place is on. */
  ownGroundSince: (at: [number, number]) => number
}
export const campusHistoryIdle = notAsked<HistoryRead, Error>('indoor-maps:history-idle')
/** The dates and the shapes they belong to. Read once someone asks for the year slider. */
export const campusHistoryAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const site = yield* get.result(campusSiteAtom)
      const [history, plan, { notStanding, groundSince, ownGroundSince }] = yield* Effect.tryPromise({
        try: (signal) =>
          Promise.all([
            files.json<unknown>(historyUrl, signal),
            files.json<unknown>(planUrl, signal),
            import('../campusHistoryGround'),
          ]),
        catch: failed,
      })
      return yield* Effect.try({
        try: (): HistoryRead => ({
          history: readCampusHistory(history),
          site,
          proposed: readCampusPlan(plan).features.filter(({ status }) => status === 'proposed'),
          notStanding,
          groundSince,
          ownGroundSince,
        }),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:history'))
