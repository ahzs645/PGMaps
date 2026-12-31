/** A local, editable copy of just the reader's additions, in sign pixels. */
import { parseUploadedLogo } from '@/branding/model'
import { crc32, dataUrlBytes } from '@/lib/bytes'
import { int, list, object, oneOf, text } from '@/lib/jsonGuards'
import { WAYS } from '../trailMap'
import { INSIDE, type PosterPicture } from './messages'
import type { Point } from './pen'
import { TRAILS, type SignEdits, type SignMark } from './signEdits'
import { PLACES, SERVICES } from './signSymbols'

const VERSION = 'pgmaps-trail-sign-v1'
export const MAX_MARKS = 200
export const MAX_POINTS = 256
export const MAX_LABEL = 48

// A refreshed survey or a different elevation grid can put the same trail in a different place.
function alignment({ runs, lifts }: PosterPicture) {
  return crc32(new TextEncoder().encode(JSON.stringify([runs, lifts])))
}

export function signDraft(hill: string, picture: PosterPicture, edits: SignEdits) {
  return JSON.stringify({ version: VERSION, hill, bearing: picture.bearing, alignment: alignment(picture), ...edits })
}

function position(input: unknown): Point {
  const [x, y] = list(input, 'Position', 2, 2)
  return [int(x, 'X', INSIDE.min, INSIDE.right), int(y, 'Y', INSIDE.min, INSIDE.bottom)]
}

function signMark(input: unknown): SignMark {
  const mark = object(input, 'Addition')
  const type = oneOf(mark.type, 'Addition type', ['place', 'trail', 'callout'] as const)
  const optional = type === 'place' ? mark.kind !== 'label' : type === 'trail' && mark.kind === 'proposed'
  const label = optional && mark.label === '' ? '' : text(mark.label, 'Name', MAX_LABEL)
  if (/[\p{Cc}]/u.test(label)) throw Error('Use a single line for each name.')
  if (type === 'callout') {
    const choices = SERVICES.map((service) => service.value)
    const services = list(mark.services, 'Services', choices.length).map((s) => oneOf(s, 'Service', choices))
    if (new Set(services).size !== services.length) throw Error('Choose each service only once.')
    return { type, label, at: position(mark.at), centre: position(mark.centre), services }
  }
  if (type === 'place') {
    const kind = oneOf(
      mark.kind,
      'Place type',
      PLACES.map((p) => p.value),
    )
    return { type, kind, label, at: position(mark.at) }
  }
  const kind = oneOf(
    mark.kind,
    'Trail type',
    TRAILS.map((t) => t.value),
  )
  const path = list(mark.path, 'Trail', MAX_POINTS, 2).map(position)
  for (let i = 1; i < path.length; i++) {
    if (Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) < 4)
      throw Error('The trail has overlapping points.')
  }
  return { type, kind, label, path }
}

export function openSignDraft(input: unknown, hill: string, picture: PosterPicture) {
  const draft = object(input, 'Sign draft')
  if (draft.version !== VERSION) throw Error('Choose a trail sign draft downloaded from PGMaps.')
  if (draft.hill !== hill) throw Error('This draft belongs to another ski hill.')
  if (draft.bearing !== picture.bearing) {
    const direction = WAYS.find((way) => Number(way.value) === draft.bearing)?.label ?? 'Best view'
    throw Error(`Switch to “${direction}” to open this draft.`)
  }
  const marks = list(draft.marks, 'Additions', MAX_MARKS).map(signMark)
  const logo = draft.logo === null ? null : parseUploadedLogo(draft.logo)
  if (logo) {
    const bytes = dataUrlBytes(logo.dataUrl)
    const signature = logo.format === 'PNG' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255]
    if (!signature.every((n, i) => n === bytes[i])) throw Error('The saved logo is invalid.')
  }
  return { marks, logo, changed: draft.alignment !== alignment(picture) }
}
