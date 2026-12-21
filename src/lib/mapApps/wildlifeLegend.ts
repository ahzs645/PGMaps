const SPECIES_COLORS: Record<string, string> = {
  Moose: '#92400e',
  Deer: '#d97706',
  Bear: '#171717',
  Elk: '#dc2626',
  Porcupine: '#525252',
  Coyote: '#facc15',
  Fox: '#ea580c',
  Wolf: '#1d4ed8',
  Beaver: '#15803d',
  Caribou: '#0d9488',
  Buffalo: '#7c2d12',
  Lynx: '#9333ea',
  Unknown: '#94a3b8',
}

export const SPECIES_FALLBACK_COLORS = [
  '#0891b2',
  '#65a30d',
  '#db2777',
  '#0369a1',
  '#ca8a04',
  '#be185d',
  '#4338ca',
  '#059669',
]

function hashSpeciesName(name: string): number {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0
  return Math.abs(hash)
}

export function getSpeciesColor(species: string): string {
  if (SPECIES_COLORS[species]) return SPECIES_COLORS[species]
  return SPECIES_FALLBACK_COLORS[hashSpeciesName(species) % SPECIES_FALLBACK_COLORS.length]
}

export const WINTER_RANGE_SPECIES: Array<{ code: string; label: string; color: string }> = [
  { code: 'M-ALAM', label: 'Moose', color: '#92400e' },
  { code: 'M-ODHE', label: 'Mule Deer', color: '#d97706' },
  { code: 'M-RATA', label: 'Caribou', color: '#0d9488' },
  { code: 'M-ORAM', label: 'Mountain Goat', color: '#0369a1' },
  { code: 'M-OVCA', label: 'Bighorn Sheep', color: '#7c3aed' },
  { code: 'M-CEEL', label: 'Elk', color: '#dc2626' },
]

export const WINTER_RANGE_FALLBACK = { label: 'Other ungulate', color: '#64748b' }
