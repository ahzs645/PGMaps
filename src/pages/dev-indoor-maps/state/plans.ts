import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { DataFiles, LocalFiles, type LocalFile } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { fitCampus, original } from '../alignment'
import blackUrl from '../fonts/black.woff?url'
import boldUrl from '../fonts/bold.woff?url'
import condensedBoldUrl from '../fonts/condensed-bold.woff?url'
import condensedItalicUrl from '../fonts/condensed-italic.woff?url'
import lightItalicUrl from '../fonts/light-italic.woff?url'
import { floorPage, planOrder, readPlan, sitePage, type PlanFloor, type PlanPaper, type PlanSymbol } from '../floorPlan'
import { outsideDoors, planExits, planSite } from '../floorPlanSource'
import { facilityFloorScene, mainFloorScene, venueFrame, venueOf, type Storey } from '../mapFloors'
import { campusPage, campusTargets } from '../campusPage'
import { mapToSite, type CampusSite } from '../campusSite'
import cityUrl from '../campus-region.json?url'
import planUrl from '../campus-plan.json?url'
import { readCampusPlan } from '../planLayers'
import { planMaps } from '../planMaps'
import { planPage, type CityBase } from '../planPage'
import type { Floor } from '../campus'
import { faceIds, faceOf, type ChosenFonts, type FaceId } from '../overheadFaces'
import { overheadPage } from '../overheadPage'
import type { FacilityLevel } from '../facilityRoutes'
import roadsUrl from '../unbc-roads.geojson?url'
import { campusAtom, campusSiteAtom, floorAtom, interiorAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The floor plans could not be drawn.'))

/** Pixels in a point: 216 to the inch. */
const PNG_DETAIL = 3

/** What a map of the campus shows besides the campus. */
export interface CampusChoices {
  /** One of `campusTargets`, in a box with an arrow. */
  target?: string
  /** The symbols outdoors as well. */
  places?: boolean
  entrances?: boolean
}
export interface PlanRequest {
  storeys: readonly Storey[]
  /** The page of the whole campus first. */
  site: boolean
  /** The coloured map of the campus before it. */
  colour?: CampusChoices
  /** The map in the design of UNBC's overhead map, after the coloured one. */
  overhead?: CampusChoices
  /** Maps of the campus plan, by the ids of `planMaps`. */
  maps?: readonly string[]
  paper: PlanPaper
  format: 'pdf' | 'svg' | 'png'
  /** As it is printed. */
  date: string
  symbols?: readonly PlanSymbol[]
}

const openFonts: Record<FaceId, string> = {
  black: blackUrl,
  bold: boldUrl,
  'condensed-bold': condensedBoldUrl,
  'condensed-italic': condensedItalicUrl,
  'light-italic': lightItalicUrl,
}
/** The fonts the person chose for the overhead map. They stay in this tab: nothing sends or keeps them. */
export const chosenFontsAtom = Atom.make<ChosenFonts>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:chosen-fonts'),
)

/** Reads font files and keeps the faces the overhead map uses. Gives the names of the ones it does not. */
export const chooseFontsAtom = toolRuntime
  .fn((chosen: readonly LocalFile[], get) =>
    Effect.gen(function* () {
      const files = yield* LocalFiles
      const { readSheetFonts } = yield* Effect.tryPromise({
        try: () => import('@/lib/mapSheet/sheetFont'),
        catch: failed,
      })
      const known: ChosenFonts = {}
      const unused: string[] = []
      for (const file of chosen) {
        const bytes = new Uint8Array(yield* files.bytes(file))
        const fonts = yield* Effect.try({
          try: () => readSheetFonts(bytes),
          catch: (error) => new Error((file.name ? file.name + ': ' : '') + failed(error).message),
        })
        for (const font of fonts) {
          const id = faceOf(font)
          if (id) known[id] = font
          // A collection has many faces of which the map uses a few.
          else if (fonts.length === 1) unused.push(font.fullName)
        }
        if (fonts.length > 1 && !fonts.some(faceOf)) unused.push(file.name ?? 'The collection')
      }
      get.set(chosenFontsAtom, { ...get(chosenFontsAtom), ...known })
      return unused
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:choose-fonts'))

/** What the maps of the campus plan show. */
export const campusPlanAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => readCampusPlan(await files.json(planUrl, signal)),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:campus-plan'))

const fontFilesAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) =>
          Object.fromEntries(
            await Promise.all(faceIds.map(async (id) => [id, await files.bytes(openFonts[id], signal)] as const)),
          ) as Record<FaceId, Uint8Array>,
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:sheet-fonts'))

/** A choice of `CampusChoices` as the pages take it. */
function campusChoices(
  campus: { network: Parameters<typeof outsideDoors>[0] },
  drawing: CampusSite,
  { target, places, entrances }: CampusChoices,
  symbols: readonly PlanSymbol[] | undefined,
) {
  return {
    target: campusTargets(drawing).find(({ id }) => id === target),
    entrances: entrances
      ? outsideDoors(campus.network, fitCampus(original)).map(({ at, inside }) => ({
          at: mapToSite(drawing, at),
          inside: mapToSite(drawing, inside),
        }))
      : [],
    symbols: places
      ? symbols
          ?.filter(({ floor }) => floor === 'outdoors')
          .map((symbol) => ({ ...symbol, position: mapToSite(drawing, [...symbol.position]) }))
      : undefined,
  }
}

/** The overhead map as it will be saved, to look at first. */
export const overheadPreviewAtom = toolRuntime
  .fn(
    (
      { overhead, paper, date, symbols }: Pick<PlanRequest, 'paper' | 'date' | 'symbols'> & { overhead: CampusChoices },
      get,
    ) =>
      Effect.gen(function* () {
        const campus = yield* get.result(campusAtom)
        const drawing = yield* get.result(campusSiteAtom)
        const files = yield* get.result(fontFilesAtom)
        const chosen = get(chosenFontsAtom)
        return yield* Effect.tryPromise({
          try: async () => {
            const { planFonts, planSvg } = await import('../floorPlanFile')
            const page = overheadPage(drawing, { paper, date, ...campusChoices(campus, drawing, overhead, symbols) })
            return planSvg(page, planFonts(files, chosen))
          },
          catch: failed,
        })
      }),
  )
  .pipe(Atom.withLabel('indoor-maps:overhead-preview'))

/** The chosen floors as one PDF, one SVG or PNG, or a ZIP file of them. The PDF library loads with the first. */
export const floorPlansAtom = toolRuntime
  .fn(({ storeys, site, colour, overhead, maps = [], paper, format, date, symbols }: PlanRequest, get) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      const campus = yield* get.result(campusAtom)
      const roads = site
        ? yield* Effect.tryPromise({
            try: (signal) => files.json<Parameters<typeof planSite>[2]>(roadsUrl, signal),
            catch: failed,
          })
        : undefined
      const chosenMaps = planMaps.filter(({ id }) => maps.includes(id))
      const plan = chosenMaps.length ? yield* get.result(campusPlanAtom) : undefined
      const city = chosenMaps.some(({ base }) => base === 'city')
        ? yield* Effect.tryPromise({ try: (signal) => files.json<CityBase>(cityUrl, signal), catch: failed })
        : undefined
      const drawing = colour || overhead || plan ? yield* get.result(campusSiteAtom) : undefined
      const fontFiles = overhead ? yield* get.result(fontFilesAtom) : undefined
      const chosenFonts = get(chosenFontsAtom)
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
          const first = Number(!!colour) + Number(!!overhead)
          const pages = plans.length + Number(site) + first + chosenMaps.length
          const options = { paper, date, pages: pages > 1 ? pages : undefined }
          const drawn = [
            ...(drawing && colour
              ? [
                  campusPage(drawing, {
                    ...options,
                    page: 1,
                    ...campusChoices(campus, drawing, { entrances: true, ...colour }, symbols),
                  }),
                ]
              : []),
            ...(drawing && overhead
              ? [overheadPage(drawing, { ...options, ...campusChoices(campus, drawing, overhead, symbols) })]
              : []),
            ...(roads
              ? [
                  sitePage(planSite(campus, fit, roads, symbols), {
                    ...options,
                    page: 1 + first,
                  }),
                ]
              : []),
            ...plans.map((plan, i) =>
              floorPage(plan, { ...options, symbols, page: i + 1 + pages - plans.length - chosenMaps.length }),
            ),
            ...(drawing && plan
              ? chosenMaps.map((map, i) =>
                  planPage(map, plan, drawing, { ...options, city, page: i + 1 + pages - chosenMaps.length }),
                )
              : []),
          ]
          const [{ planFonts, planPdf, planSvgs }, { zipBlob }] = await Promise.all([
            import('../floorPlanFile'),
            import('@/lib/download'),
          ])
          const fonts = fontFiles && planFonts(fontFiles, chosenFonts)
          if (format === 'pdf') {
            const data = planPdf(await import('jspdf'), drawn, fonts)
            return {
              name: drawn.length > 1 ? 'unbc-floor-plans.pdf' : planSvgs(drawn)[0].name.replace(/svg$/, 'pdf'),
              blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
            }
          }
          const svgs = planSvgs(drawn, fonts)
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
