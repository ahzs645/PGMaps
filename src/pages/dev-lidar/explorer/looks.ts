import type { ViewState } from './viewState'

/** What a look sets: how points are drawn. Their colours' meaning, the filters and the camera stay as they are. */
export type LookState = Pick<
  ViewState,
  | 'shape'
  | 'size'
  | 'fill'
  | 'growth'
  | 'edl'
  | 'outline'
  | 'strength'
  | 'projection'
  | 'ramp'
  | 'reverse'
  | 'light'
  | 'snow'
>

const PLAIN: LookState = {
  shape: 'circle',
  size: 0,
  fill: false,
  growth: 1,
  edl: false,
  outline: false,
  strength: 1,
  projection: 'orthographic',
  ramp: 'Forest',
  reverse: false,
  light: false,
  snow: false,
}

export const LOOKS = [
  {
    id: 'points',
    label: 'Points',
    about: 'Each return is a small dot. Gaps show what the laser missed.',
    state: PLAIN,
  },
  {
    id: 'blocks',
    label: 'Blocks',
    about: 'Flat squares that grow until they meet, with dark outlines. Crowns read as solid shapes at any zoom.',
    state: {
      ...PLAIN,
      shape: 'square',
      size: 2,
      fill: 'flat',
      growth: 0.75,
      edl: true,
      outline: true,
      projection: 'perspective',
      ramp: 'Viridis',
    },
  },
  {
    id: 'bubbles',
    label: 'Bubbles',
    about: 'Round balls that grow until they meet, with soft shading. Good for the form of a crown up close.',
    state: { ...PLAIN, size: 2, fill: 'round', edl: true, strength: 1.5, projection: 'perspective' },
  },
  {
    id: 'shaded',
    label: 'Shaded',
    about: 'Small square points with soft edge shading. Shows depth and keeps the detail.',
    state: {
      ...PLAIN,
      shape: 'square',
      edl: true,
      strength: 1.25,
      projection: 'perspective',
      ramp: 'Viridis',
    },
  },
  {
    id: 'sketch',
    label: 'Sketch',
    about: 'Outlined shapes on a light background, for print and slides.',
    state: {
      ...PLAIN,
      size: 2,
      fill: 'flat',
      growth: 0.75,
      edl: true,
      outline: true,
      strength: 2,
      projection: 'perspective',
      ramp: 'Yellow-green',
      light: true,
    },
  },
  {
    id: 'fine',
    label: 'Fine',
    about: 'The smallest dots, so you can look through the crowns to stems and ground.',
    state: { ...PLAIN, size: 1 },
  },
] as const satisfies readonly { id: string; label: string; about: string; state: LookState }[]

export type Look = (typeof LOOKS)[number]

/** The look that a view has now, or none once a setting of it was changed. */
export const lookOf = (s: LookState): Look | undefined =>
  LOOKS.find(({ state }) => (Object.keys(state) as (keyof LookState)[]).every((key) => state[key] === s[key]))

const KEY = 'pgmaps-lidar-explorer-look'
/** A link that says anything about the look keeps its own. */
const OWN = ['v', 'preset', 'shape', 'size', 'fill', 'edl', 'palette', 'projection', 'light', 'snow']

export function keepLook(id: Look['id']) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Storage can be off. The look then lasts as long as the plot is open.
  }
}

/** The look picked last, for a plot that is opened by name alone. */
export function keptLook(hash: string): LookState | undefined {
  const p = new URLSearchParams(hash.slice(1, 2001))
  if (OWN.some((key) => p.has(key))) return
  try {
    const id = localStorage.getItem(KEY)
    return LOOKS.find((look) => look.id === id)?.state
  } catch {
    return
  }
}
