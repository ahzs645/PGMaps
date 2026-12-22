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
export const parcelName = (parcel: Parcel) => {
  const kind = parcelKind(parcel)
  const plan = parcel.plan ? `, plan ${parcel.plan}` : ''
  if (kind === 'way') return `Right-of-way${plan || ', no plan number'}`
  if (kind === 'road') return `Road${plan}`
  return `${kind === 'private' ? 'Private lot' : parcel.owner === 'Local Government' ? 'Local government land' : 'Crown land'}${plan}`
}

/** What the report's place touches: lots and Crown land to hear from, and the right-of-way the pipe runs in there. */
export function landOf(dig: Dig) {
  const near = dig.parcels.filter((parcel) => parcel.near)
  const of = (kind: ParcelKind) =>
    near.filter((parcel) => parcelKind(parcel) === kind).sort((a, b) => b.pipeM - a.pipeM)
  const ways = of('way')
  // One plan is registered over many parcels: add its parts up.
  const plans = new Map<string, number>()
  for (const { plan, pipeM } of ways) if (plan && pipeM) plans.set(plan, (plans.get(plan) ?? 0) + pipeM)
  return {
    private: of('private'),
    public: of('public'),
    ways,
    /** Right-of-way plans the drawn pipe runs in, the longest first. */
    plans: [...plans].sort((a, b) => b[1] - a[1]).map(([plan, metres]) => ({ plan, metres })),
  }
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
