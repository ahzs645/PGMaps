/** Named reporting areas overlap. In particular a basin contains its sub-basins.
 * Schedule B, Table 2.0, signed June 7, 2018. Match both unit and spatial local name.
 * Upper and Lower Tisdall are the portions above and below the Tisdall Lake outlet. */
import catalogue from '../../../packages/legal-rules/catalogue/sources.json'
export const horseflySource = catalogue.sources.find((s) => s.id === 'bc.fsw.horsefly.2018')!
export const horseflyOrder = horseflySource.url + '#page=7'
export const horseflyProvision = 'Schedule B, objective 8 and Table 2.0'
export const horseflyNotice =
  'Use forest land and cumulative disturbance across all holders in each reporting area. Verify hydrologic recovery. Review objective 8 exceptions for essential insect suppression or qualified assessment of high-mortality salvage.'
export function horseflyNote(ref?: string) {
  if (ref === 'horsefly-15')
    return 'Footnote a recommends no further forest cover loss until a qualified professional confirms low streamflow hazard through recovery and restored channel stability and riparian function.'
  if (ref === 'horsefly-22a' || ref === 'horsefly-22b')
    return 'Footnote b separates Tisdall at the creek outlet of Tisdall Lake. The lower portion is more sensitive.'
  return ''
}
export const horseflyUnits: Readonly<Record<string, readonly [string, number | null]>> = {
  1: ['Horsefly River', null],
  2: ['Moffat Creek', 20],
  3: ['Mussel Creek', 40],
  4: ['Blue Moon Creek', 40],
  5: ['Upper Moffat Creek', 20],
  6: ['McIntosh Lakes', 40],
  7: ['Moffat Lakes', 20],
  8: ['McKusky Creek', 20],
  9: ['Upper McKusky Creek', 30],
  10: ['North McKusky Creek', 20],
  11: ['Sky Creek', 20],
  12: ['McKinley Creek', 20],
  13: ['McKinley Creek above Bosk Lake', 30],
  14: ['Bassett Creek', 20],
  15: ['Molybdenite Creek', 20],
  16: ['Upper Horsefly River', 20],
  17: ['MacKay River', 20],
  18: ['Little Horsefly River', 35],
  19: ['Prairie Creek', 20],
  20: ['Doreen Creek', 25],
  21: ['Black Creek', 20],
  '22a': ['Upper Tisdall Creek', 30],
  '22b': ['Lower Tisdall Creek', 20],
  23: ['Patenaude Creek', 20],
  24: ['Sucker Creek', 40],
  25: ['Woodjam Creek', 20],
  26: ['Deerhorn Creek', 30],
  27: ['South Horsefly 3', 25],
  28: ['Harvie Creek', 25],
  29: ['Sawley Creek', 25],
  30: ['Club Creek', 25],
  31: ['South Horsefly 1', 20],
  32: ['South Horsefly 2', 20],
  33: ['Wilmot Creek', 40],
}
export function horseflyMatch(unit?: string, local?: string) {
  const key = unit?.trim().toLowerCase()
  if (!key || !Object.prototype.hasOwnProperty.call(horseflyUnits, key)) return
  const [name, limit] = horseflyUnits[key]
  if (name.toLowerCase() !== local?.trim().toLowerCase()) return
  return { name, limit, ref: 'horsefly-' + key }
}
export function horseflyReference(ref?: string) {
  const unit = /^horsefly-(\d+[ab]?)$/.exec(ref ?? '')?.[1]
  return unit ? horseflyUnits[unit] : undefined
}
