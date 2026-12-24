import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { DataFiles } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { fitCampus, original } from '../alignment'
import { floorPage, planOrder, readPlan, sitePage, type PlanFloor, type PlanPaper, type PlanSymbol } from '../floorPlan'
import { outsideDoors, planExits, planSite } from '../floorPlanSource'
import { facilityFloorScene, mainFloorScene, venueFrame, venueOf, type Storey } from '../mapFloors'
import { campusPage, campusTargets } from '../campusPage'
import { mapToSite } from '../campusSite'
import type { Floor } from '../campus'
import type { FacilityLevel } from '../facilityRoutes'
import roadsUrl from '../unbc-roads.geojson?url'
import { campusAtom, campusSiteAtom, floorAtom, interiorAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The floor plans could not be drawn.'))

/** Pixels in a point: 216 to the inch. */
const PNG_DETAIL = 3

export interface PlanRequest {
  storeys: readonly Storey[]
  /** The page of the whole campus first. */
  site: boolean
  /** The coloured map of the campus before it. */
  colour?: {
    /** One of `campusTargets`, in a box with an arrow. */
    target?: string
    /** The symbols outdoors as well. */
    places?: boolean
  }
  paper: PlanPaper
  format: 'pdf' | 'svg' | 'png'
  /** As it is printed. */
  date: string
  symbols?: readonly PlanSymbol[]
}

/** The chosen floors as one PDF, one SVG or PNG, or a ZIP file of them. The PDF library loads with the first. */
export const floorPlansAtom = toolRuntime
  .fn(({ storeys, site, colour, paper, format, date, symbols }: PlanRequest, get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const campus = yield* get.result(campusAtom)
      const roads = site
        ? yield* Effect.tryPromise({
            try: (signal) => files.json<Parameters<typeof planSite>[2]>(roadsUrl, signal),
            catch: failed,
          })
        : undefined
      const drawing = colour && (yield* get.result(campusSiteAtom))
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
          const pages = plans.length + Number(site) + Number(!!drawing)
          const options = { paper, date, pages: pages > 1 ? pages : undefined }
          const drawn = [
            ...(drawing
              ? [
                  campusPage(drawing, {
                    ...options,
                    page: 1,
                    entrances: outsideDoors(campus.network, fit).map(({ at, inside }) => ({
                      at: mapToSite(drawing, at),
                      inside: mapToSite(drawing, inside),
                    })),
                    target: campusTargets(drawing).find(({ id }) => id === colour.target),
                    symbols: colour.places
                      ? symbols
                          ?.filter(({ floor }) => floor === 'outdoors')
                          .map((symbol) => ({ ...symbol, position: mapToSite(drawing, [...symbol.position]) }))
                      : undefined,
                  }),
                ]
              : []),
            ...(roads
              ? [
                  sitePage(planSite(campus, fit, roads, symbols), {
                    ...options,
                    page: 1 + Number(!!drawing),
                  }),
                ]
              : []),
            ...plans.map((plan, i) => floorPage(plan, { ...options, symbols, page: i + 1 + pages - plans.length })),
          ]
          const [{ planPdf, planSvgs }, { zipBlob }] = await Promise.all([
            import('../floorPlanFile'),
            import('@/lib/download'),
          ])
          if (format === 'pdf') {
            const data = planPdf(await import('jspdf'), drawn)
            return {
              name: drawn.length > 1 ? 'unbc-floor-plans.pdf' : planSvgs(drawn)[0].name.replace(/svg$/, 'pdf'),
              blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
            }
          }
          const svgs = planSvgs(drawn)
          if (format === 'png') {
            const { sheetPngBlob } = await import('@/lib/mapSheet/sheetPng')
            const images: { name: string; blob: Blob }[] = []
            // One at a time: each is a picture of many megabytes while it is drawn.
            for (const [i, { name, data }] of svgs.entries())
              images.push({
                name: name.replace(/svg$/, 'png'),
                blob: await sheetPngBlob(new TextDecoder().decode(data), drawn[i].width, drawn[i].height, PNG_DETAIL),
              })
            if (images.length === 1) return images[0]
            const data = await Promise.all(
              images.map(async ({ name, blob }) => ({ name, data: new Uint8Array(await blob.arrayBuffer()) })),
            )
            return { name: 'unbc-floor-plans-png.zip', blob: await zipBlob(data) }
          }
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
