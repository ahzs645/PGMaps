/**
 * Holds the lines of the campus model against the photos on the map, all at once (`docs/indoor-maps.md`, **Check many
 * photos at once**). It tells the photos whose camera is off from the places where the model is:
 *
 *   views.json      for each photo, the share of the model's lines that lies on an edge of it, in all and by layer, and
 *                   with `--nearby` the camera next to it that fits better
 *   places.json     where most photos that fit elsewhere have nothing for a line of the model, the largest first
 *   place-01-1.jpg  the first of these places, ringed, in the photos that show it best
 *   view-01.jpg     the photos that fit worst
 *
 * The measuring is the page's own (`photos/closer/checkViews.ts`), asked of a dev server, so a change of the model that is
 * not live yet can be held against the photos too.
 */
/* global localStorage */
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const MODULE = '/src/pages/dev-indoor-maps/photos/closer/checkViews.ts'
/** Photos between two words of how far it is. */
const AT_ONCE = 12
/** Photos that a tab looks at, and tabs at work at the same time: about half the processor. */
const TO_A_TAB = 360
const TABS = 4
/** Photos that show each place. */
const SHOWN = 3
/** `how` for a camera that was only guessed: it cannot tell anything of the model, and the fault is known. */
const GUESSED =
  /^(Recorded by the phone|Set between|Turned from the photos beside|The phone’s direction|The phone's direction)/

/** The flat photos with a camera, by the floor that the model has open for them. */
export function byFloor(photos, floors) {
  const placed = photos.filter(
    ({ camera, pano, level }) => camera && !pano && level && (level === 'outdoors' || /^\d/.test(level)),
  )
  const all = Map.groupBy(placed, ({ level }) => level)
  return [...all].filter(([level]) => !floors || floors.includes(level)).sort(([a], [b]) => a.localeCompare(b))
}
/** A long list in parts as long as each other, none longer than `most`. */
export function inParts(list, most) {
  const count = Math.ceil(list.length / most)
  return Array.from({ length: count }, (_, i) =>
    list.slice(Math.round((i * list.length) / count), Math.round(((i + 1) * list.length) / count)),
  )
}
export const isGuessed = ({ how = '' }) => GUESSED.test(how)

export async function checkViews(photos, { folder, origin, page, pictures, nearby, most, floors }) {
  await mkdir(folder, { recursive: true })
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({
    ...(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' }),
    args: ['--use-angle=metal', '--ignore-gpu-blocklist'],
  })
  const views = []
  const places = []
  const sheet = async (name, tab, photo, words, mark) => {
    const url = await tab.evaluate(
      async ([module, one, more]) => (await import(module)).pictureOf(one, more),
      [MODULE, photo, { pictures, words, ...(mark && { mark }) }],
    )
    await writeFile(path.join(folder, name), Buffer.from(url.split(',')[1], 'base64'))
  }
  try {
    const context = await browser.newContext({ viewport: { width: 1300, height: 800 } })
    await context.route('**/photo-library/**', (route) =>
      ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort(),
    )
    await context.addInitScript((address) => localStorage.setItem('pgmaps-photo-server', address), origin)
    const open = async (floor, list) => {
      const tab = await context.newPage()
      await tab.goto(`${page.replace(/\/$/, '')}/dev/indoor-maps?view=photos&photo=${list[0].id}&beside=window`)
      const until = Date.now() + 90_000
      const ready = () =>
        tab.evaluate(
          async ([module, indoors]) => (await import(module)).isReady(indoors),
          [MODULE, floor !== 'outdoors'],
        )
      while (!(await ready())) {
        // prettier-ignore
        if (Date.now() > until) throw Error('The model did not open.')
        await wait(300)
      }
      return tab
    }
    const measure = (tab, some, asked) =>
      tab.evaluate(
        async ([module, them, more]) => (await import(module)).checkViews(them, more),
        [MODULE, some, { pictures, nearby, ...asked }],
      )
    /** The parts of all floors, of which each free tab takes the next. */
    const parts = byFloor(photos, floors).flatMap(([floor, list]) =>
      inParts(list, TO_A_TAB).map((some) => ({ floor, list, some })),
    )
    const started = Date.now()
    let count = 0
    const waiting = [...parts]
    const work = async () => {
      for (let part = waiting.shift(); part; part = waiting.shift()) {
        const { floor, some } = part
        const tab = await open(floor, some)
        part.done = []
        for (let i = 0; i < some.length; i += AT_ONCE) {
          const few = some.slice(i, i + AT_ONCE)
          part.done.push(...(await measure(tab, few.filter((one) => !isGuessed(one)), {}))) // prettier-ignore
          // A guessed camera has no say on the model.
          part.done.push(...(await measure(tab, few.filter(isGuessed), { fits: Infinity })))
          count += few.length
        }
        part.votes = await tab.evaluate(async (module) => (await import(module)).votes(), MODULE)
        await tab.close()
        console.log(`${count} photos, ${((Date.now() - started) / 1000).toFixed(0)} s`)
      }
    }
    await Promise.all(Array.from({ length: TABS }, work))
    const tell = async ([floor, some]) => {
      const { list } = some[0]
      const done = some.flatMap((part) => part.done)
      const tab = await open(floor, list)
      views.push(...done.map((one) => ({ floor, ...one })))
      for (const { votes } of some)
        await tab.evaluate(async ([module, said]) => (await import(module)).join(said), [MODULE, votes])
      const found = await tab.evaluate(async (module) => (await import(module)).placesOff(), MODULE)
      const known = new Map(list.map((photo) => [photo.id, photo]))
      const named = found.slice(0, most).map((place, i) => ({ name: `place-${floor}-${String(1 + i).padStart(2, '0')}`, floor, ...place })) // prettier-ignore
      places.push(...named)
      const shares = done.filter(({ not, points }) => !not && points > 60).map(({ share }) => Math.round(100 * share)).sort((a, b) => a - b) // prettier-ignore
      console.log(`${floor}: ${done.length} photos, ${shares[shares.length >> 1]}% of the lines on an edge in the middle one, ${found.length} places off`) // prettier-ignore
      return async () => {
        for (const { name, ...place } of named)
        for (const [i, id] of place.off.slice(0, SHOWN).entries())
          await sheet(`${name}-${i + 1}.jpg`, tab, known.get(id), `${name} ${place.layer}, off in ${place.off.length} of ${place.seen.length}`, place) // prettier-ignore
        const worst = done.filter(({ not, points }) => !not && points > 60).sort((a, b) => a.share - b.share)
        for (const [i, { id }] of worst.slice(0, most).entries())
          await sheet(`view-${floor}-${String(i + 1).padStart(2, '0')}.jpg`, tab, known.get(id), id.slice(0, 8))
        await tab.close()
      }
    }
    const drawings = await Promise.all([...Map.groupBy(parts, ({ floor }) => floor)].map(tell))
    const inOrder = (list) =>
      JSON.stringify(
        list.sort((a, b) => a.floor.localeCompare(b.floor)),
        null,
        1,
      )
    await writeFile(path.join(folder, 'views.json'), inOrder(views))
    await writeFile(path.join(folder, 'places.json'), inOrder(places))
    // Last, as the pictures need the most room on the disk.
    await Promise.all(drawings.map((draw) => draw()))
  } finally {
    await browser.close()
  }
}
