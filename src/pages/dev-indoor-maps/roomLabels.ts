/**
 * Which rooms a floor names, and when. A floor has up to 444 rooms and most are offices, corridors
 * and cupboards, so a label has to earn its place: landmarks first, other rooms as the map comes
 * closer, and nothing at all for the parts of a building no one looks for. Shared by the campus map,
 * the Sport Centre and Forestry Laboratory drawings and PGMaps Field. No DOM.
 */

import type { LabelGroup } from './campusMarks'
import { roomSigns } from './roomSigns'

/** From what a visitor looks for first to what shows only when it is chosen. */
export type LabelRank = 'landmark' | 'amenity' | 'room' | 'detail' | 'number' | 'never'
export interface RoomLabel {
  rank: LabelRank
  /** One or two lines, split at a line break. */
  text: string
  /** Keep the search identifier out of the selected map marker. */
  omitId?: boolean
  /** A picture above the text: "logo/nugss" or "icon/coffee". */
  mark?: string
}

/** Descriptive route keys for the brochure's unnumbered public areas. */
export const isSportArea = (id: string) => /^14-[A-Z]/.test(id)

export function selectedRoomLabel(id: string, label?: RoomLabel) {
  if (!label) return id
  if (isSportArea(id)) return label.text.replace('\n', ' ')
  return !label.omitId && label.rank !== 'amenity' && !label.text.includes(id)
    ? label.text + ' · ' + id
    : label.text.replace('\n', ' · ')
}

/** The words on a chosen room's pin: the name of who is there when it comes with the number, or the room's own. */
export const pinLabel = (id: string, own?: RoomLabel, named?: RoomLabel) =>
  selectedRoomLabel(id, named?.text.includes(id) ? named : own)

// Passages and plant. Their numbers are for the search, not for the map.
const never =
  /corridor|circulation|hallway|stair|ves[t]?ibule|janitor|utilidor|alcove|\bcomm\b|comm closet|elevator|unnamed|^no name|^open |^native |catwalk|bridge|^link$|elect\b|electrical|mech\b|\bmech\b|mech room|sprinkler|fire |server|closet|entrance$|hopper/i
// Rooms with a purpose but no visitors: the number is the useful label.
const behind =
  /storage|stores?\b|office|chem stor|chemical|gas|solvent|acids?\b|hazard|radio active|spill|receiving|recycl|filing|file|print|copy|kitchen|dish|caterer|freezer|autoclave|cold room|equipment|water|support|processing|isolation|acquisitions|in process|control|projection|work ?station|workspace|work area|admin|reception$|waiting|wait room|mailroom|prep|exam|respite|sectionalizing|repair|observation|tele room|data, map|closet/i
const landmarks: [RegExp, string | undefined][] = [
  [/^book ?store$/i, undefined],
  [/^library services desk$/i, 'Library desk'],
  [/^(general collections|stack area)$/i, 'Library stacks'],
  [/^reading lounge$/i, 'Library reading lounge'],
  [/^lower dining hall$/i, 'Dining hall'],
  [/^(grab'n go|food pick up)$/i, 'Food'],
  [/^coffee$/i, undefined],
  [
    /^(agora|theatre|rotunda|student commons|senate|cashiers|first aid|art studio|pride centre|chaplaincy)$/i,
    undefined,
  ],
  [/^womens centre$/i, "Women's Centre"],
  [/^first nations? gallery$/i, 'First Nations gallery'],
  [/^archives open area$/i, 'Archives'],
  [/^nurse office$/i, 'Nurse'],
  // The Northern Sport Centre.
  [/^reception and ticket desk$/i, 'Reception'],
  [/^(gymnasium|field house|training track|squash court|multipurpose gym|cardio equipment)$/i, undefined],
]
/** Alike rooms, which people tell apart by number; their colour already says what they are. */
const numbered = /^(tiered )?classroom|^seminar$|^multi ?purpose seminar$|^(large |research )?meeting/i
/** The same, and small enough to wait until the map is closer. */
const small = /^group study$|^study room$|^(pbl|tutor|sim|sim tech) room$|breakout room/i
const known =
  /\blabs?\b|lounge|study|carrel|studio|centre|gallery|hall\b|computing|computer|library|board ?room|room$|archive|greenhouse|herbarium|nucleus|atrium|plaza|lobby|foyer|workshop|event|smudge|counsell|display|common|mpl/i

const sentence = (name: string) => (/[a-z]/.test(name) || name.length < 6 ? name : name.toLowerCase())
const tidy = (raw: string) => {
  const name = sentence(raw).replace(/^a, ?v room$/i, 'AV room')
  return (name[0].toUpperCase() + name.slice(1)).replace(/\s*,\s*/g, ', ').replace(/\blab\b/g, 'Lab')
}

/** A room's label. `visitor` is for a short list of places already chosen for visitors. */
export function roomLabel(number: string, description: string, visitor = false): RoomLabel {
  const sign = roomSigns.get(number)
  if (sign) return { rank: sign.rank, text: sign.label ?? sign.name + (sign.number ? '\n' + number : '') }
  const name = description.split(' · ')[0].trim()
  if (/washroom|all gender|^w, ?c$/i.test(name)) return { rank: 'amenity', text: 'WC' }
  if (visitor && isSportArea(number)) {
    const text = name.replace(' and ', ' and\n')
    return { rank: 'landmark', text }
  }
  if (/^lecture theatre$/i.test(name)) return { rank: 'landmark', text: 'Lecture theatre\n' + number }
  const landmark = landmarks.find(([match]) => match.test(name))
  if (landmark) return { rank: 'landmark', text: landmark[1] ?? tidy(name) }
  if (visitor) return { rank: 'detail', text: /lobby|foyer/i.test(name) ? tidy(name) : number }
  if (!name || never.test(name)) return { rank: 'never', text: number }
  if (/^lab$/i.test(name)) return { rank: 'detail', text: number }
  if (numbered.test(name)) return { rank: 'room', text: number }
  if (small.test(name)) return { rank: 'detail', text: number }
  // A name the rules do not know could be anyone's or anything's, so the number stands for it.
  if (behind.test(name) || !known.test(name)) return { rank: 'number', text: number }
  return {
    rank: /\blab|imaging|confocal|culture|bases|instrument/i.test(name) || name.length > 22 ? 'detail' : 'room',
    text: tidy(name),
  }
}

/** The screen pixels a metre of floor must take before each kind of label shows. */
export const showsFrom: Record<LabelRank, number> = {
  landmark: 0,
  amenity: 5,
  room: 7,
  detail: 11,
  number: 18,
  never: Infinity,
}
/** The ranks of label that a visitor left off the map. */
export const ranksWithout = (off: ReadonlySet<LabelGroup>): ReadonlySet<LabelRank> =>
  new Set<LabelRank>([
    ...(off.has('rooms') ? (['landmark', 'room', 'detail', 'number'] as const) : []),
    ...(off.has('washrooms') ? (['amenity'] as const) : []),
  ])
/** Lifts are landmarks for anyone who needs one. */
export const LIFTS_FROM = 4
/** Pixels to a metre on a web Mercator map of 512-pixel tiles. */
export const mapScale = (zoom: number, latitude: number) =>
  (512 * 2 ** zoom) / (40075016.68557849 * Math.cos((latitude * Math.PI) / 180))

const order: LabelRank[] = ['landmark', 'amenity', 'room', 'detail', 'number', 'never']
/** Clear space kept round each kind of label: wide for names, so a floor reads as a few places. */
const space: Record<LabelRank, [number, number]> = {
  landmark: [10, 8],
  amenity: [12, 10],
  room: [26, 18],
  detail: [26, 18],
  number: [14, 10],
  never: [0, 0],
}
const BESIDE = 2
/** The same words are not said again within this distance. */
const AGAIN = 220

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface LabelCandidate extends RoomLabel {
  /** Its middle on screen and its size, in pixels. */
  x: number
  y: number
  width: number
  height: number
  /** Whether it was on the last frame: it then keeps its place against a newcomer. */
  shown?: boolean
}

/** The labels to draw, by position in the list, so that none touches another or a `taken` box. */
export function chooseLabels(labels: readonly LabelCandidate[], scale: number, taken: readonly Box[] = []): number[] {
  const boxes: Box[] = []
  const said = new Map<string, LabelCandidate[]>()
  const kept: number[] = []
  const turn = labels
    .map((label, i) => ({ label, i, place: order.indexOf(label.rank) * 2 + (label.shown ? 0 : 1) }))
    .filter(({ label }) => scale >= showsFrom[label.rank] * (label.shown ? 0.95 : 1))
    .sort((a, b) => a.place - b.place || a.i - b.i)
  for (const { label, i } of turn) {
    const alike = said.get(label.text) ?? []
    const apart = label.shown ? AGAIN * 0.9 : AGAIN
    if (alike.some((a) => Math.hypot(a.x - label.x, a.y - label.y) < (label.rank === 'amenity' ? apart / 2 : apart)))
      continue
    // Already on the map, it may come a little closer to its neighbours before it has to go.
    const [across, down] = space[label.rank].map((s) => (label.shown ? s * 0.6 : s))
    const box = {
      x0: label.x - label.width / 2,
      y0: label.y - label.height / 2,
      x1: label.x + label.width / 2,
      y1: label.y + label.height / 2,
    }
    const meets = (b: Box, dx: number, dy: number) =>
      box.x0 - dx < b.x1 && box.x1 + dx > b.x0 && box.y0 - dy < b.y1 && box.y1 + dy > b.y0
    // A name may stand right beside a lift or a route's end: it is words that crowd words.
    if (taken.some((b) => meets(b, BESIDE, BESIDE)) || boxes.some((b) => meets(b, across, down))) continue
    boxes.push(box)
    said.set(label.text, [...alike, label])
    kept.push(i)
  }
  return kept
}

/** How far a place is from a line, in the line's own units. */
export function distanceTo(line: readonly (readonly number[])[], x: number, y: number) {
  let near = Infinity
  line.forEach(([bx, by], i) => {
    const [ax, ay] = line[Math.max(0, i - 1)]
    const [dx, dy] = [bx - ax, by - ay]
    const along = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0
    near = Math.min(near, Math.hypot(x - ax - along * dx, y - ay - along * dy))
  })
  return near
}
/** While a trip is shown, only landmarks and the rooms it passes keep their labels. */
export const NEAR_ROUTE = 9

const written: Record<LabelRank, { size: number; weight: number }> = {
  landmark: { size: 13, weight: 700 },
  amenity: { size: 10, weight: 700 },
  room: { size: 11.5, weight: 600 },
  detail: { size: 11, weight: 600 },
  number: { size: 10.5, weight: 500 },
  never: { size: 10.5, weight: 500 },
}
/** These rules for the visitor's own drawing of the main building, which PGMaps Field shows. */
export function visitorLabels<F>(describe: (floor: F, number: string) => string | undefined) {
  return {
    name(floor: F, number: string) {
      const label = roomLabel(number, describe(floor, number) ?? '')
      return label.rank === 'never' ? undefined : { ...label, ...written[label.rank] }
    },
    choose(labels: readonly (LabelCandidate & { fromRoute?: number })[], scale: number, taken: readonly Box[]) {
      const near = labels.flatMap(({ rank, fromRoute = 0 }, i) =>
        rank === 'landmark' || fromRoute <= NEAR_ROUTE ? [i] : [],
      )
      const kept = chooseLabels(
        near.map((i) => labels[i]),
        scale,
        taken,
      )
      return kept.map((i) => near[i])
    },
  }
}
