import type { CrimeCategory } from './types'

export const CRIME_CATEGORY_COLORS: Record<CrimeCategory, string> = {
  'Break & Enter': '#ef4444',
  'Bike Theft': '#a855f7',
  'Other Theft': '#f97316',
  Mischief: '#eab308',
  'Theft of Vehicle': '#3b82f6',
  'Theft from Vehicle': '#14b8a6',
}

const CRIME_CODES: [code: RegExp, name: string][] = [
  [/^BreakEnter/, 'Break & Enter'],
  [/^Bike/, 'Bike Theft'],
  [/^Mischief/, 'Mischief'],
  // The city also writes "Vehicle-From" and "VehicleoOf".
  [/^Vehicle-?From/, 'Theft from Vehicle'],
  [/^Vehicle-?o?Of/, 'Theft of Vehicle'],
  [/^Theft/, 'Theft'],
]

/** The city's codes in words: `VehicleFromU5k` is a theft from a vehicle, under $5,000. */
export function crimeTypeName(code: string): string {
  const name = CRIME_CODES.find(([pattern]) => pattern.test(code))?.[1]
  const value = /^[A-Za-z-]+([UO])5k$/.exec(code)?.[1]
  if (!name || (!value && !/^[A-Za-z-]+$/.test(code))) return code
  return value ? name + (value === 'U' ? ' under $5,000' : ' over $5,000') : name
}

export function getCrimeCategory(crimeType: string): CrimeCategory {
  if (crimeType.startsWith('Break')) return 'Break & Enter'
  if (crimeType.startsWith('Bike')) return 'Bike Theft'
  if (crimeType.startsWith('Mischief')) return 'Mischief'
  if (crimeType.startsWith('Theft of Vehicle')) return 'Theft of Vehicle'
  if (crimeType.startsWith('Theft from Vehicle')) return 'Theft from Vehicle'
  return 'Other Theft'
}

export function getCrimeCategoryColor(crimeType: string): string {
  return CRIME_CATEGORY_COLORS[getCrimeCategory(crimeType)] ?? '#64748b'
}
