/** What the open ground is made of: the timber on it, or how steep it is. DOM- and network-free. */
export interface GroundClass {
  label: string
  color: string
}
export interface TimberClass extends GroundClass {
  /** As it reads after a number of hectares. */
  short: string
}
/** Place 0 is always "not known", never a class of its own. */
export const TIMBER: TimberClass[] = [
  { label: 'No stand mapped', short: 'not mapped', color: '#e5e7eb' },
  { label: 'Conifer, 80 years or older', short: 'older conifer', color: '#1f6f43' },
  { label: 'Conifer, under 80 years', short: 'younger conifer', color: '#8cc98f' },
  { label: 'Aspen, birch or cottonwood leads', short: 'aspen, birch or cottonwood', color: '#e9b949' },
  { label: 'Few or no trees', short: 'with few or no trees', color: '#c9b79c' },
]
/** Stands this old or older are drawn as the older conifer class. PGMaps' own figure. */
export const OLDER_YEARS = 80

export const SLOPE: GroundClass[] = [
  { label: 'No elevation', color: '#e5e7eb' },
  { label: 'Under 30%', color: '#dcead2' },
  { label: '30 to 45%', color: '#f0b45c' },
  { label: 'Over 45%', color: '#c8452f' },
]
/** Where the slope classes break, in percent. */
export const SLOPE_BREAKS = [30, 45] as const
export const slopeClass = (percent: number) =>
  Number.isNaN(percent) ? 0 : percent < SLOPE_BREAKS[0] ? 1 : percent <= SLOPE_BREAKS[1] ? 2 : 3

/** Aspen, cottonwood, birch, alder, maple and the other broadleaf codes of the inventory. */
const BROADLEAF = /^(A|E|D|M|G|K|Q|R|U|V|W|XH)/
export function timberClass({
  BCLCS_LEVEL_2: cover,
  SPECIES_CD_1: species,
  PROJ_AGE_1: age,
}: Record<string, unknown>): number {
  // The inventory names a species and an age on some ground it does not call treed, and leaves some unreported.
  if (cover === null || cover === undefined || cover === '') return 0
  if (cover !== 'T') return 4
  if (typeof species !== 'string' || !species.trim()) return 4
  if (BROADLEAF.test(species.trim())) return 3
  // A conifer stand with no age is not called old.
  return typeof age === 'number' && age >= OLDER_YEARS ? 1 : 2
}
