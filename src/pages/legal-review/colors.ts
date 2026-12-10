/**
 * How a case is drawn by its standing: raised, waiting on answers, settled, or not assessed. Each
 * is one of the application's status tokens (src/index.css), so it follows the theme and the
 * colour mode: raised is warning, waiting is info, settled is success, not assessed is the muted
 * text, and the selected case is the foreground. DOM- and network-free.
 */
export const CASE_TOKENS = {
  raised: '--warning',
  open: '--info',
  settled: '--success',
  notAssessed: '--muted-foreground',
  evidence: '--primary',
  selected: '--foreground',
} as const
export type CaseColourKey = keyof typeof CASE_TOKENS
export type CaseStanding = Exclude<CaseColourKey, 'selected'>

/** For the page: CSS colours that read the token where they are drawn. */
export const CASE_COLOURS = Object.fromEntries(
  Object.entries(CASE_TOKENS).map(([k, token]) => [k, `hsl(var(${token}))`]),
) as Record<CaseColourKey, string>

/** The light theme's values, for a map drawn before the tokens can be read. */
export const CASE_FALLBACK: Record<CaseColourKey, string> = {
  raised: 'hsl(26, 90.5%, 37.1%)',
  open: 'hsl(201.3, 96.3%, 32.2%)',
  settled: 'hsl(142.4, 71.8%, 29.2%)',
  notAssessed: 'hsl(0, 0%, 45.1%)',
  evidence: 'hsl(0, 0%, 9%)',
  selected: 'hsl(0, 0%, 3.9%)',
}

/**
 * A token's channels as written in src/index.css ("26 90.5% 37.1%") as a colour MapLibre reads
 * ("hsl(26, 90.5%, 37.1%)"); null when they do not read as hue, saturation and lightness.
 */
export function tokenColour(channels: string | null | undefined): string | null {
  const parts = (channels ?? '').trim().split(/[\s,]+/)
  if (parts.length !== 3) return null
  const [h, s, l] = parts
  if (!Number.isFinite(Number(h)) || !/^[\d.]+%$/.test(s) || !/^[\d.]+%$/.test(l)) return null
  return `hsl(${Number(h)}, ${s}, ${l})`
}

export const CASE_STANDING_WORDS: Record<CaseStanding, string> = {
  raised: 'A rule raised for review',
  open: 'Rules waiting on an answer',
  settled: 'Every rule settled',
  notAssessed: 'Not assessed on its date',
  evidence: 'Footprint evidence review',
}
