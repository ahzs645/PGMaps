import type { Hours } from '../../../src/pages/dev-indoor-maps/openHours'

export type DirectoryKind = 'student' | 'service' | 'food' | 'library' | 'research' | 'administration' | 'academic'
export type DirectoryRoom = { room: string; what?: string; source: string; enter?: string }
export type DirectoryLink = { title: string; url: string }
export type DirectoryIcon =
  | 'food'
  | 'coffee'
  | 'shop'
  | 'book'
  | 'study'
  | 'computer'
  | 'printing'
  | 'lab'
  | 'science'
  | 'art'
  | 'music'
  | 'radio'
  | 'news'
  | 'sport'
  | 'health'
  | 'care'
  | 'child'
  | 'access'
  | 'people'
  | 'talk'
  | 'nature'
  | 'world'
  | 'money'
  | 'records'
  | 'mail'
  | 'security'
  | 'repairs'
  | 'office'
  | 'building'
  | 'help'
export type DirectoryShow = 'logo' | 'icon' | 'name'
export type DirectoryGroup = {
  id: string
  name: string
  kind: DirectoryKind
  url: string
  short?: string
  aka?: string[]
  parent?: string
  logo?: string
  /** Stands for it on the map where it has no logo. */
  icon?: DirectoryIcon
  /** What stands for it on the map. Left out, its icon if it has one and no logo, or nothing more. */
  show?: DirectoryShow
  /** Pages besides `url`, such as a booking form or a menu. */
  links?: DirectoryLink[]
  /** Opening hours. `source` and `checked` are always given. */
  hours?: Hours
  /** The public desk's own number, like 250-960-5555. Never a person's. */
  phone?: string
  note?: string
  place?: string
  /** The floor it is on, where no room is published. */
  floor?: { building: string; floor: string }
  rooms?: DirectoryRoom[]
  together?: boolean
  front?: string
}
export type DirectoryPerson = {
  slug: string
  modified?: string
  name: string
  titles: string[]
  rooms: string[]
  groups: string[]
  office?: string
  campus?: string
}
/** campus-directory.json. The same shape as `OfficePacket` in offices.ts, which the dev server cannot import. */
export type DirectoryPacket = {
  format: 'campus-directory'
  version: 1
  retrieved: string
  groups: DirectoryGroup[]
  people: DirectoryPerson[]
  order?: Record<string, string[]>
  entrances?: Record<string, string[]>
}

/** `says` is the words on the source page that give the room. The refresh checks them. */
export type ReviewedRoom = DirectoryRoom & { says?: string }
export type ReviewedGroup = Omit<DirectoryGroup, 'rooms'> & { rooms?: ReviewedRoom[] }
/** organizations.json. */
export type Reviewed = {
  groups: ReviewedGroup[]
  /** How UNBC's own sections are sorted. `null` leaves one out. */
  sections: Record<string, DirectoryKind | null>
  /** Names to use for sections in place of UNBC's. */
  names: Record<string, string>
  /** Which group comes first in a room that several share, by room. */
  order?: Record<string, string[]>
  entrances?: Record<string, string[]>
}
export type Problem = { id?: string; field?: string; message: string }

/** A person as a page or `keptPerson` gives them. */
export type ReadPerson = {
  slug: string
  modified?: string
  name: string
  titles: string[]
  office: string
  rooms: string[]
  campus: string[]
  sections: [id: string, name: string][]
}

export const kinds: readonly DirectoryKind[]
export const icons: readonly DirectoryIcon[]
export const shows: readonly DirectoryShow[]
export function contactPage(id: string): string
export function spokenName(name: string): string
export function buildDirectory(input: {
  people: ReadPerson[]
  locations: Record<string, { source: string; rooms: string[]; place?: string }>
  reviewed: Reviewed
  retrieved: string
}): { directory: DirectoryPacket; unsorted: string[] }
export function keptPerson(last: DirectoryPerson, groupNames: Map<string, string>): ReadPerson
export function rebuildDirectory(input: {
  packet: DirectoryPacket
  base: Reviewed
  reviewed: Reviewed
}): DirectoryPacket
/** Takes anything, since a file or a request may hold anything. */
export function problems(
  reviewed: unknown,
  options?: { rooms?: (room: string) => boolean; logos?: Iterable<string>; packet?: DirectoryPacket },
): Problem[]
export function formatReviewed(reviewed: Reviewed): string
export function changes(
  before: Pick<DirectoryPacket, 'people'>,
  after: Pick<DirectoryPacket, 'people'>,
): { added: string[]; removed: string[]; moved: string[] }
export function serialize(packet: DirectoryPacket): string
