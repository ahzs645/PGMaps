/** Room for the hill, its title and its key. All positions are in the picture's coordinates, before printing. */
import type { SkiHill } from '../skiHill'
import type { Land } from './ground'
import { posterSize, type PosterLayout } from './messages'
import { Page } from './page'
import { stretchesOf } from './paint'
import type { Box } from './pen'
import { chooseView, type Room } from './view'

const CARD_W = 800
export const INSET = { w: CARD_W - 40, h: 620 }
export const EDGE = 44
export const FRAME = 96
const TITLE = { x: 0, y: 0, w: 1300, h: 215 }
const SIGN_TITLE = { x: 174, y: 210, w: 440, h: 400 }

export function layOut(hill: SkiHill, land: Land, layout: PosterLayout, bearing: number | null, keyHeight: number) {
  const { w, h } = posterSize(layout, 1)
  const sign = layout === 'sign'
  const room: Room = sign
    ? { left: 320, right: w - 320, top: 330, bottom: h - 408 }
    : { left: 110, right: w - 110, top: 440, bottom: h - 190 }
  const chosen = chooseView(land, hill, room, bearing ?? undefined, sign)
  const lay = (space: Room, way?: number) => {
    if (sign) return new Page(hill, chosen, w, h, space, null, true)
    const view = way === undefined ? chosen : chooseView(land, hill, space, way)
    let page = new Page(hill, view, w, h, space)
    // Land behind a low hill stands above it. Leave sky behind the title.
    for (let tries = 0; tries < 3; tries++) {
      const over = TITLE.h + 40 - page.horizon(TITLE.w)
      if (over <= 0) break
      space = { ...space, top: space.top + over * 1.15 }
      page = new Page(hill, view, w, h, space)
    }
    return page
  }
  let page = lay(room)
  let lines = page.lines()
  const unclear = page.unclear()
  const cardH = keyHeight + (unclear.length ? INSET.h + 20 : 0)
  const edge = sign ? FRAME + 72 : EDGE
  const y = h - (sign ? 305 : EDGE + 40) - cardH
  const corners = [edge, w - edge - CARD_W].map((x) => ({ x, y, w: CARD_W, h: cardH }))
  if (sign) corners.reverse()
  const titles = sign ? [SIGN_TITLE, { ...SIGN_TITLE, x: w - SIGN_TITLE.x - SIGN_TITLE.w }] : [TITLE]
  const points = [
    ...Object.values(lines.runs).flatMap(({ parts }) => parts),
    ...Object.values(lines.lifts),
    ...(sign && hill.boundary.length ? [page.line(hill.boundary)] : []),
  ]
    .flatMap(stretchesOf)
    .flat()
  const free = (b: Box) =>
    !points.some(([x, y]) => x > b.x - 20 && x < b.x + b.w + 20 && y > b.y - 20 && y < b.y + b.h + 20)
  const title = titles.find(free)
  const box = corners.find(free)
  if (!box || !title) {
    // Both corners occupied. Re-fit the hill between the two pieces of type, without changing sides.
    page = lay(
      {
        ...room,
        ...(!box && { bottom: y - 50 }),
        ...(!title && { top: SIGN_TITLE.y + SIGN_TITLE.h + 80 }),
      },
      bearing ?? chosen.bearing,
    )
    lines = page.lines()
  }
  return { page, lines, unclear, box: box ?? corners[0], title: title ?? titles[0] }
}
