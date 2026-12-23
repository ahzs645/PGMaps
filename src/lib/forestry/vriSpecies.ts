/**
 * Common names for the forest inventory's species codes (VRI `SPECIES_CD_n`), tried as given, then by their first
 * two letters, then by the first: a public code list, not a style.
 */
const SPECIES_NAMES: Readonly<Record<string, string>> = {
  FD: 'Douglas-fir',
  F: 'Douglas-fir',
  HW: 'western hemlock',
  HM: 'mountain hemlock',
  H: 'hemlock',
  CW: 'western redcedar',
  C: 'western redcedar',
  YC: 'yellow-cedar',
  Y: 'yellow-cedar',
  PL: 'lodgepole pine',
  PY: 'ponderosa pine',
  PW: 'western white pine',
  PA: 'whitebark pine',
  P: 'pine',
  SX: 'hybrid spruce',
  SW: 'white spruce',
  SE: 'Engelmann spruce',
  SS: 'Sitka spruce',
  SB: 'black spruce',
  S: 'spruce',
  BA: 'amabilis fir',
  BL: 'subalpine fir',
  BG: 'grand fir',
  B: 'true fir',
  LW: 'western larch',
  L: 'larch',
  DR: 'red alder',
  D: 'red alder',
  AT: 'trembling aspen',
  AC: 'cottonwood',
  EP: 'paper birch',
  E: 'birch',
  MB: 'bigleaf maple',
}

export function speciesName(code: string): string | null {
  const upper = code.trim().toUpperCase()
  return SPECIES_NAMES[upper] ?? SPECIES_NAMES[upper.slice(0, 2)] ?? SPECIES_NAMES[upper.slice(0, 1)] ?? null
}
