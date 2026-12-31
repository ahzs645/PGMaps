import { readBoundedText } from '@/lib/boundedText'
import { radiusLimits, themeRoles, type ThemeRole } from '@/lib/interfaceTheme'
import { int, oneOf, strictObject, text } from '@/lib/jsonGuards'
import { paletteContrast } from '@/lib/paletteScale'

const schema = 'pgmaps-workspace-theme-v1'
const maxBytes = 16 * 1024
const colours = [...themeRoles.map(([key]) => key), 'text', 'mutedText'] as const
// Additional, named roles from Arcer's desktop and attribute table. No keys from
// the file are ever used directly as CSS property names.
const proColours = [
  'pro-body',
  'pro-disabled',
  'pro-edge',
  'pro-control',
  'pro-scroll',
  'pro-scroll-hover',
  'pro-accent',
  'pro-select-line',
  'pro-chrome-hover',
  'pro-tab',
  'pro-on-tab',
  'tv-head',
  'tv-row',
  'tv-odd',
  'tv-line',
  'tv-hover',
  'tv-edited',
  'tv-on-selected',
  'tv-selected',
] as const

type Palette = Record<ThemeRole, string> & { text?: string; mutedText?: string }
type ProPalette = Record<(typeof proColours)[number], string>

export type WorkspaceTheme = {
  schema: typeof schema
  name: string
  radius: number
  light: Palette
  dark: Palette
} & ({ style: 'standard' | 'desktop' } | { style: 'arcgis-pro'; pro: { light: ProPalette; dark: ProPalette } })

export interface LinkedTheme {
  link: string
  theme: WorkspaceTheme
}

/** Users share a Pages URL. Only request the directory's JSON, never the page or a stylesheet. */
export function workspaceThemeSource(value: string) {
  const input = value.trim()
  const invalid = 'Enter a public HTTPS theme page or JSON link.'
  if (!input || input.length > 2048 || /[\s\\]/.test(input)) throw Error(invalid)
  let url: URL
  try {
    url = new URL(input.includes(':') ? input : `https://${input}`)
  } catch {
    throw Error(invalid)
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/\.[a-z][\da-z-]*$/i.test(url.hostname) ||
    /\.(?:localhost|local|internal)$/i.test(url.hostname)
  )
    throw Error(invalid)

  // Only the public address is needed. Do not keep tracking parameters or fragments in preferences.
  url.search = ''
  url.hash = ''
  url.pathname = url.pathname.replace(/\/index\.html?$/i, '/')
  const json = /\.json$/i.test(url.pathname)
  if (!json && !url.pathname.endsWith('/')) url.pathname += '/'
  if (
    /^\/arcer\/(?:theme\.json)?$/i.test(url.pathname) &&
    ['projects.ahmadjalil.com', 'project.ahmadjalil.com', 'ahzs645.github.io'].includes(url.hostname)
  ) {
    url.hostname = 'projects.ahmadjalil.com'
    url.pathname = url.pathname.toLowerCase()
  }
  const manifest = json ? url.href : new URL('theme.json', url).href
  return { link: url.href, manifest }
}

/** A shared PGMaps link must not silently contact an arbitrary third party. */
export function canOpenThemeLink(link: string) {
  try {
    return workspaceThemeSource(link).manifest === 'https://projects.ahmadjalil.com/arcer/theme.json'
  } catch {
    return false
  }
}

function hexColour(colour: unknown): string {
  if (typeof colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(colour)) throw Error('Invalid theme colour.')
  return colour
}

function palette(value: unknown): Palette {
  const raw = strictObject(value, 'Palette', colours)
  const result: Partial<Palette> = {}
  for (const role of colours) {
    const colour = raw[role]
    if ((role === 'text' || role === 'mutedText') && colour === undefined) continue
    result[role] = hexColour(colour)
  }
  // PGMaps derives readable foregrounds when a theme omits its own text colours.
  for (const surface of ['background', 'card', 'popover', 'secondary', 'muted', 'accent'] as const) {
    const fill = result[surface]!
    if (
      (result.text && paletteContrast(result.text, fill) < 4.5) ||
      (result.mutedText && paletteContrast(result.mutedText, fill) < 4.5)
    ) {
      throw Error('Insufficient text contrast.')
    }
  }
  return result as Palette
}

function proPalette(value: unknown, base: Palette): ProPalette {
  const raw = strictObject(value, 'Desktop palette', proColours)
  const result = {} as ProPalette
  for (const role of proColours) result[role] = hexColour(raw[role])
  if (paletteContrast(result['pro-tab'], result['pro-on-tab']) < 4.5) throw Error('Insufficient tab contrast.')
  if (paletteContrast(result['tv-selected'], result['tv-on-selected']) < 4.5)
    throw Error('Insufficient selection contrast.')
  for (const surface of ['tv-head', 'tv-row', 'tv-odd', 'tv-hover', 'tv-edited'] as const) {
    if (!base.text || paletteContrast(result[surface], base.text) < 4.5) throw Error('Insufficient table contrast.')
  }
  return result
}

/** Arcer's desktop view uses the same inherited colour scheme as the surrounding site. */
export function desktopVariables(theme: WorkspaceTheme): Record<string, string> {
  if (theme.style !== 'arcgis-pro') return {}
  const { light, dark } = theme.pro
  return Object.fromEntries(proColours.map((key) => [`--${key}`, `light-dark(${light[key]}, ${dark[key]})`]))
}

/** Validate both new downloads and previously saved copies. No custom CSS, HTML, URLs or fonts. */
export function parseWorkspaceTheme(value: unknown): WorkspaceTheme {
  const source = strictObject(value, 'Theme', ['schema', 'name', 'style', 'radius', 'light', 'dark', 'pro'])
  const base = {
    schema: oneOf(source.schema, 'Schema', [schema] as const),
    name: text(source.name, 'Theme name', 48),
    radius: int(source.radius, 'Radius', radiusLimits.min, radiusLimits.max),
    light: palette(source.light),
    dark: palette(source.dark),
  }
  const style = oneOf(source.style ?? 'standard', 'Style', ['standard', 'desktop', 'arcgis-pro'] as const)
  if (style === 'arcgis-pro') {
    const pro = strictObject(source.pro, 'Desktop', ['light', 'dark'])
    return { ...base, style, pro: { light: proPalette(pro.light, base.light), dark: proPalette(pro.dark, base.dark) } }
  }
  if (source.pro !== undefined) throw Error('Unexpected desktop roles.')
  return { ...base, style }
}

export async function loadWorkspaceTheme(link: string, signal: AbortSignal): Promise<LinkedTheme> {
  const source = workspaceThemeSource(link)
  const response = await fetch(source.manifest, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-cache',
  }).catch(() => {
    throw Error('Could not reach this theme. Check the link and connection.')
  })
  if (!response.ok) throw Error(`Could not load the theme (HTTP ${response.status}). Check the page link.`)
  const content = await readBoundedText(response, {
    maxBytes,
    signal,
    tooLarge: 'Theme files must be 16 KB or smaller.',
  })
  try {
    return { link: source.link, theme: parseWorkspaceTheme(JSON.parse(content)) }
  } catch {
    throw Error('This link does not provide a valid PGMaps workspace theme.')
  }
}

export function readWorkspaceTheme(key: string): LinkedTheme | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const saved = strictObject(JSON.parse(raw), 'Saved theme', ['link', 'theme'])
    const { link } = workspaceThemeSource(text(saved.link, 'Theme link', 2048))
    return { link, theme: parseWorkspaceTheme(saved.theme) }
  } catch {
    return null
  }
}
