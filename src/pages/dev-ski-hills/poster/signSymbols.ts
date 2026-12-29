/** Print symbols in sign pixels, drawn with the same vector pen on the map and in its key. */
import type { Pen, Point } from './pen'
import { INSIDE } from './messages'

export const PLACES = [
  { value: 'label', label: 'Text label' },
  { value: 'parking', label: 'Parking' },
  { value: 'first-aid', label: 'First aid' },
  { value: 'lodge', label: 'Lodge' },
  { value: 'tickets', label: 'Tickets' },
  { value: 'info', label: 'Guest services' },
  { value: 'washrooms', label: 'Washrooms' },
  { value: 'food', label: 'Food and drink' },
  { value: 'drinks', label: 'Bar' },
  { value: 'rentals', label: 'Rentals' },
  { value: 'school', label: 'Ski school' },
  { value: 'retail', label: 'Shop' },
  { value: 'club', label: 'Ski club' },
  { value: 'childcare', label: 'Childcare' },
  { value: 'building', label: 'Public building' },
] as const
export type PlaceKind = (typeof PLACES)[number]['value']
export const SERVICES = PLACES.filter((place) => place.value !== 'label')
export type Service = (typeof SERVICES)[number]['value']

/** Let several services point to the same building without hiding the building or offsetting their locations. */
export function serviceCallout(pen: Pen, name: string, at: Point, centre: Point, services: Service[]) {
  const blue = '#155a83'
  const white = '#ffffff'
  const rows = Math.ceil(services.length / 7)
  const columns = rows ? Math.ceil(services.length / rows) : 0
  const size = 24 * Math.min(1, 320 / Math.max(1, pen.width(name, 24)))
  const w = Math.max(126, pen.width(name, size) * 1.12 + 24, columns * 39 + 17)
  const h = 37 + 38 * rows
  const x = Math.max(INSIDE.min + w / 2, Math.min(INSIDE.right - w / 2, centre[0]))
  let y = Math.max(INSIDE.min + h / 2, Math.min(INSIDE.bottom - h / 2, centre[1]))
  // If the two clicks are very close, make enough room to see the arrow.
  if (Math.abs(at[0] - x) < w / 2 + 30 && Math.abs(at[1] - y) < h / 2 + 30) {
    const below = at[1] + h + 30 <= INSIDE.bottom && (y > at[1] || at[1] - h - 30 < INSIDE.min)
    y = at[1] + (below ? 1 : -1) * (h / 2 + 30)
  }
  const length = Math.hypot(x - at[0], y - at[1])
  const dx = (x - at[0]) / length
  const dy = (y - at[1]) / length
  const arrow = (u: number, v: number): Point => [at[0] + u * dx - v * dy, at[1] + u * dy + v * dx]
  pen.stroke([at, [x, y]], white, 9)
  pen.stroke([at, [x, y]], blue, 4)
  pen.fill([at, arrow(19, -8), arrow(19, 8)], blue)
  pen.rect({ x: x - w / 2 - 4, y: y - h / 2 - 4, w: w + 8, h: h + 8 }, white)
  pen.rect({ x: x - w / 2 - 2, y: y - h / 2 - 2, w: w + 4, h: h + 4 }, blue)
  pen.rect({ x: x - w / 2, y: y - h / 2, w, h }, white)
  pen.write(name, x, y - h / 2 + 19, size, blue, 0, 'center')
  services.forEach((kind, i) => {
    const row = Math.floor(i / columns)
    const count = Math.min(columns, services.length - row * columns)
    placeSymbol(pen, kind, x + ((i % columns) - (count - 1) / 2) * 39, y - h / 2 + 53 + row * 38, 32)
  })
}

export function placeSymbol(pen: Pen, kind: PlaceKind, x: number, y: number, side: number) {
  const k = side / 32
  const white = '#ffffff'
  const paint = kind === 'first-aid' ? '#b22432' : kind === 'building' ? '#805537' : '#163b6b'
  const square = (s: number, color: string) => pen.rect({ x: x - s / 2, y: y - s / 2, w: s, h: s }, color)
  const at = ([u, v]: Point): Point => [x + u * k, y + v * k]
  const line = (...path: Point[]) => pen.stroke(path.map(at), white, 2.3 * k)
  const fill = (...path: Point[]) => pen.fill(path.map(at), white)
  square(38 * k, white)
  square(side, paint)
  switch (kind) {
    case 'parking':
    case 'info':
    case 'washrooms':
      pen.write(
        kind === 'parking' ? 'P' : kind === 'info' ? 'i' : 'WC',
        x,
        y,
        (kind === 'washrooms' ? 16 : 27) * k,
        white,
        0,
        'center',
      )
      break
    case 'first-aid':
      pen.stroke([at([0, -11]), at([0, 11])], white, 6 * k)
      pen.stroke([at([-11, 0]), at([11, 0])], white, 6 * k)
      break
    case 'lodge':
      fill([-12, -1], [0, -11], [12, -1], [9, -1], [9, 10], [3, 10], [3, 2], [-3, 2], [-3, 10], [-9, 10], [-9, -1])
      break
    case 'tickets':
      line([-11, -7], [11, -7], [11, -3], [8, 0], [11, 3], [11, 7], [-11, 7], [-11, 3], [-8, 0], [-11, -3], [-11, -7])
      line([3, -7], [3, 7])
      break
    case 'food':
      line([-10, -10], [-10, -2], [-3, -2], [-3, -10])
      line([-6.5, -10], [-6.5, 10])
      line([7, 10], [7, -10], [4, -5], [4, 1], [7, 1])
      break
    case 'drinks':
      line([-11, -9], [11, -9], [0, 2], [-11, -9])
      line([0, 2], [0, 10])
      line([-6, 10], [6, 10])
      break
    case 'rentals':
      line([-8, 10], [6, -10], [9, -11])
      line([8, 10], [-6, -10], [-9, -11])
      break
    case 'school':
      fill([-13, -4], [0, -11], [13, -4], [0, 3])
      line([-7, 3], [-7, 6], [0, 9], [7, 6], [7, 3])
      line([11, -4], [11, 5])
      break
    case 'retail':
      line([-9, -4], [9, -4], [10, 10], [-10, 10], [-9, -4])
      line([-4, -3], [-4, -8], [0, -11], [4, -8], [4, -3])
      break
    case 'club':
      line([-7, 11], [-7, -11])
      fill([-7, -11], [11, -5], [-7, 2])
      break
    case 'childcare':
      pen.dot(at([-6, -8]), 3 * k, white)
      pen.dot(at([7, -3]), 2.5 * k, white)
      line([-6, -2], [-6, 9])
      line([7, 2], [7, 9])
      line([-11, 3], [-6, -2], [2, 6], [7, 2], [11, 6])
      break
  }
}
