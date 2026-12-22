/** The digging reports in full, and the registered parcels each one could be on. */
import type { Point } from './model'

export interface Parcel {
  id: number
  name: string
  pid: string | null
  plan: string | null
  class: string
  owner: string
  ha: number
  /** Within 30 m of the stretch of pipe the report could be about. */
  near: boolean
  /** Metres of that stretch inside it. */
  pipeM: number
  rings: Point[][]
}
export interface Dig {
  id: string
  point: Point
  company: string
  pipeline: string
  submitted: string
  found: string
  foundBy: string
  diameterMm: number
  work: string
  distanceM: number
  depthM: number
  coverM: number
  consent: string
  locate: string
  located: string
  coverRemoved: string
  concern: string
  signs: string
  cause: string
  product: string
  after: string[]
  /** The place it is in, and how far along the pipe drawn there. */
  site: 'coldwater' | 'shelley'
  line: string
  km: number
  /** Metres of pipe the report could be about, and how many of them have no lot, road or Crown parcel on the map. */
  stretchM: number
  bareM: number
  /** Right-of-way plans the drawn pipe runs in, the longest first. */
  plans: { plan: string; metres: number }[]
  parcels: Parcel[]
}

export type ParcelKind = 'private' | 'public' | 'way' | 'road'
export const parcelKind = ({ class: kind, owner }: Pick<Parcel, 'class' | 'owner'>): ParcelKind =>
  kind === 'Interest' ? 'way' : kind === 'Road' ? 'road' : owner === 'Private' ? 'private' : 'public'
export const parcelColors: Record<ParcelKind, string> = {
  private: '#8fc7ff',
  public: '#9aa79c',
  way: '#ffffff',
  road: '#6f6f6f',
}
/** What each kind of parcel means for the pipe. */
export const parcelAbout: Record<ParcelKind, string> = {
  private: 'Someone owns this land',
  public: 'Public land',
  way: 'A strip registered for a line or a road to use, over land that others own',
  road: 'Road allowance',
}
export const parcelName = (parcel: Parcel) => {
  const kind = parcelKind(parcel)
  const plan = parcel.plan ? `, plan ${parcel.plan}` : ''
  if (kind === 'way') return `Right-of-way${plan || ', no plan number'}`
  if (kind === 'road') return `Road${plan}`
  return `${kind === 'private' ? 'Private lot' : parcel.owner === 'Local Government' ? 'Local government land' : 'Crown land'}${plan}`
}

/** What the report's place touches: lots and Crown land to hear from. */
export function landOf(dig: Dig) {
  const near = dig.parcels.filter((parcel) => parcel.near)
  const of = (kind: ParcelKind) =>
    near.filter((parcel) => parcelKind(parcel) === kind).sort((a, b) => b.pipeM - a.pipeM)
  return { private: of('private'), public: of('public') }
}

/** The dig a condition was raised from. */
export const digOf = (digs: readonly Dig[], condition: { id: string }) =>
  digs.find((dig) => condition.id === `digging-${dig.id.toLowerCase()}`)

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
/** Whose land it could be, in a sentence. */
export function landWords(dig: Dig): string {
  const land = landOf(dig)
  const parts = [
    ...(land.private.length ? [plural(land.private.length, 'private lot')] : []),
    ...(land.public.length ? [plural(land.public.length, 'piece of public land', 'pieces of public land')] : []),
  ]
  return parts.join(' and ') || 'no parcel on the map'
}

/** The stretch the map has no lot for, in a sentence: the owners listed are then not the whole list. */
export const bareWords = (dig: Dig): string =>
  dig.bareM >= 50
    ? `For ${dig.bareM.toLocaleString('en-CA')} m of the ${dig.stretchM.toLocaleString('en-CA')} m of pipe the report could be about, the map shows no lot at all. Ask the Crown land office who holds that ground.`
    : ''
/** The right-of-way plans along the stretch, and what they leave out. */
export const planWords = (dig: Dig): string =>
  dig.plans
    .filter(({ metres }) => metres >= 50)
    .map(({ plan, metres }) => `plan ${plan} for ${metres.toLocaleString('en-CA')} m`)
    .join(' and ')
