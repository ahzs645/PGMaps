import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { DataFiles } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { fitCampus, original } from '../alignment'
import { floorPage, planOrder, readPlan, sitePage, type PlanFloor, type PlanPaper, type PlanSymbol } from '../floorPlan'
import { planExits, planSite } from '../floorPlanSource'
import { facilityFloorScene, mainFloorScene, venueFrame, venueOf, type Storey } from '../mapFloors'
import type { Floor } from '../campus'
import type { FacilityLevel } from '../facilityRoutes'
import roadsUrl from '../unbc-roads.geojson?url'
import { campusAtom, floorAtom, interiorAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The floor plans could not be drawn.'))

export interface PlanRequest {
  storeys: readonly Storey[]
  /** The page of the whole campus first. */
  site: boolean
  paper: PlanPaper
  format: 'pdf' | 'svg'
  /** As it is printed. */
  date: string
  symbols?: readonly PlanSymbol[]
}

/** The chosen floors as one PDF, one SVG or a ZIP file of SVGs. The PDF library loads with the first. */
export const floorPlansAtom = toolRuntime
  .fn(({ storeys, site, paper, format, date, symbols }: PlanRequest, get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const campus = yield* get.result(campusAtom)
      const roads = site
        ? yield* Effect.tryPromise({
            try: (signal) => files.json<Parameters<typeof planSite>[2]>(roadsUrl, signal),
            catch: failed,
          })
        : undefined
      const order = planOrder(storeys) as Storey[]
      const interiors = order.some((storey) => venueOf(storey) !== 'main') ? yield* get.result(interiorAtom) : undefined
      const fit = fitCampus(original)
      const exits = planExits(campus.network)
      const plans: PlanFloor[] = []
      for (const storey of order) {
        const venue = venueOf(storey)
        const frame = venueFrame(venue, fit)
        const doors = { showRooms: true, framePassages: false }
        if (venue === 'main') {
          const drawing = yield* get.result(floorAtom(storey as Floor))
          plans.push(readPlan(mainFloorScene(storey as Floor, drawing, campus.directory, frame, false, doors), exits))
        } else {
          const floor = interiors?.buildings.flatMap((b) => b.floors).find((f) => f.id === storey)
          if (!floor) return yield* Effect.fail(new Error('This floor has no drawing.'))
          plans.push(readPlan(facilityFloorScene(storey as FacilityLevel, floor, frame, false, doors), exits))
        }
        // Each floor is up to half a second of work. Let the page draw in between.
        yield* Effect.sleep(0)
      }
      return yield* Effect.tryPromise({
        try: async () => {
          const pages = plans.length + Number(site)
          const options = { paper, date, pages: pages > 1 ? pages : undefined }
          const drawn = [
            ...(roads
              ? [sitePage(planSite(campus, venueFrame('main', fit), roads, symbols), { ...options, page: 1 })]
              : []),
            ...plans.map((plan, i) => floorPage(plan, { ...options, symbols, page: i + 1 + Number(site) })),
          ]
          const [{ planPdf, planSvgs }, { zipBlob }] = await Promise.all([
            import('../floorPlanFile'),
            import('@/lib/download'),
          ])
          if (format === 'pdf') {
            const data = planPdf(await import('jspdf'), drawn)
            return {
              name: 'unbc-floor-plans.pdf',
              blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
            }
          }
          const svgs = planSvgs(drawn)
          return svgs.length === 1
            ? {
                name: svgs[0].name,
                blob: new Blob([svgs[0].data as Uint8Array<ArrayBuffer>], { type: 'image/svg+xml' }),
              }
            : { name: 'unbc-floor-plans-svg.zip', blob: await zipBlob(svgs) }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:floor-plans'))
