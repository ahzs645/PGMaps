/** The public library speaks a deliberately smaller protocol than the private photo server. */
import { draftOf, type HandDraft } from './handPlacing'
import { checks, eyeHeight, LENS, levels, type LibraryPhoto, type PhotoCheck } from './library'

export type SharedPhoto = LibraryPhoto & { version: string }
export type Role = 'viewer' | 'editor' | 'manager'
export interface Listing {
  id: string
  version: string
  level: string
  pano: boolean
  check?: string
  width?: number
  height?: number
  lat?: number
  lng?: number
  bearing?: number
  pitch?: number
  altitudeMeters?: number
  roll?: number
  hfov?: number
  shiftX?: number
  shiftY?: number
}

const floor = (value: string | null) => levels.find((level) => level === value)
export function sharedPhoto(row: Listing, index: number): SharedPhoto {
  const { id, version, pano, width, height, lat, lng, bearing, pitch, roll, hfov, altitudeMeters, shiftX, shiftY } = row
  const level = floor(row.level)
  const photo: SharedPhoto = { id, name: 'Photo ' + (index + 1), version, pano, width, height, level }
  if (lat !== undefined && lng !== undefined) {
    if (bearing === undefined) photo.spot = { lat, lng }
    else {
      if (row.check && Object.hasOwn(checks, row.check)) photo.check = row.check as PhotoCheck
      photo.camera = {
        lat,
        lng,
        bearing,
        pitch: pitch ?? 0,
        roll: roll ?? 0,
        hfov: hfov ?? LENS,
        altitudeMeters: altitudeMeters ?? eyeHeight(level, null),
        shiftX,
        shiftY,
      }
    }
  }
  return photo
}

export function pose(draft: HandDraft) {
  return {
    level: draft.level ?? '',
    ...(draft.at && { lat: draft.at.lat, lng: draft.at.lng, bearing: draft.bearing ?? 0, pitch: draft.pitch ?? 0 }),
  }
}

/** Links contain only the proposed camera. Opening one never changes a record. */
export function proposalLink(origin: string, draft: HandDraft) {
  const url = new URL('/dev/indoor-maps', origin)
  url.search = new URLSearchParams({ view: 'photos', photo: draft.id }).toString()
  url.hash = new URLSearchParams(Object.entries(pose(draft)).map(([k, v]) => [k, String(v)])).toString()
  return url.href
}

export function readProposal(photo: LibraryPhoto, hash: string): HandDraft | undefined {
  const fields = new URLSearchParams(hash.slice(1))
  function number(key: string) {
    const raw = fields.get(key)
    return raw?.trim() && fields.getAll(key).length === 1 ? Number(raw) : NaN
  }
  const lat = number('lat'),
    lng = number('lng'),
    bearing = number('bearing'),
    pitch = number('pitch')
  const value = fields.get('level')
  if (
    !(
      lat >= 53.853 &&
      lat <= 53.933 &&
      lng >= -122.874 &&
      lng <= -122.754 &&
      bearing >= 0 &&
      bearing <= 360 &&
      pitch >= -90 &&
      pitch <= 90 &&
      (value === '' || floor(value))
    )
  )
    return
  return { ...draftOf(photo), at: { lat, lng }, bearing, pitch, level: floor(value), levelSaid: true }
}
