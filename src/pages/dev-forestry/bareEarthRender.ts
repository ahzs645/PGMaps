/**
 * The four-panel sheets' bare-earth render (`ReportImages.bareEarth`): the road view from a saved view's framed pose,
 * after harvest, with no trees, the drawn ground read as bare ground and the recipe's figure style draped on it. Taken
 * by the page's `captureReportImages` only when the recipe asks (`recipeOptions.bareEarth === 'render'`) and prints the
 * four-panel sheets. What the render changes on the road view and puts back, when a recipe wants one, the key a kept
 * render is held under and why a view has none. Display only: never the scene, the run or a saved view. No DOM or
 * network access.
 */
import type { DriveState } from './Sidebar'

/** The part that prints a bare-earth panel. */
export const BARE_EARTH_PART = 'four-panel-sheets'

/** Whether a recipe's report takes a bare-earth render: it prints the four-panel sheets and asks for a render there. */
export function wantsBareEarthRender(recipe: {
  parts: readonly string[]
  options?: { bareEarth?: 'analysis' | 'render' } | undefined
}): boolean {
  return recipe.options?.bareEarth === 'render' && recipe.parts.includes(BARE_EARTH_PART)
}

/**
 * The road view's look while a bare-earth render is taken: no drawn timber, no imagery, no planning-note white, no
 * analysis colours, no draped EVQO or landform (the figure style draws the landform), no haze. Each is put back after
 * (`bareEarthRestore`). The figure style itself is not a drive setting here: the page draws the recipe's style in place
 * of the reviewer's while the render is taken, so the export's own context (which reads its figure style, `FigureLook`)
 * never changes under it.
 */
export const BARE_EARTH_DRIVE = {
  forest: false,
  imagery: false,
  reportLook: false,
  showAnalysis: false,
  showEvqo: false,
  showLandform: false,
  haze: false,
} as const satisfies Partial<DriveState>

export type BareEarthLook = { [K in keyof typeof BARE_EARTH_DRIVE]: DriveState[K] }

/** The reviewer's settings the render changes, as they stand before it. */
export function bareEarthLookOf(drive: Pick<DriveState, keyof typeof BARE_EARTH_DRIVE>): BareEarthLook {
  const out = {} as Record<keyof typeof BARE_EARTH_DRIVE, boolean>
  for (const key of Object.keys(BARE_EARTH_DRIVE) as Array<keyof typeof BARE_EARTH_DRIVE>) out[key] = drive[key]
  return out
}

/** What puts the reviewer's settings back: each one the render changed and that still differs, nothing else. */
export function bareEarthRestore(
  before: BareEarthLook,
  now: Pick<DriveState, keyof typeof BARE_EARTH_DRIVE>,
): Partial<BareEarthLook> {
  const patch: Partial<Record<keyof typeof BARE_EARTH_DRIVE, boolean>> = {}
  for (const key of Object.keys(BARE_EARTH_DRIVE) as Array<keyof typeof BARE_EARTH_DRIVE>)
    if (now[key] !== before[key]) patch[key] = before[key]
  return patch
}

/** Whether the road view already draws the bare-earth look's settings. */
export function drawsBareEarthLook(drive: Pick<DriveState, keyof typeof BARE_EARTH_DRIVE>): boolean {
  return (Object.keys(BARE_EARTH_DRIVE) as Array<keyof typeof BARE_EARTH_DRIVE>).every(
    (key) => drive[key] === BARE_EARTH_DRIVE[key],
  )
}

/**
 * The key a view's bare-earth render is kept under (Save & export's `pictureCache`): the scene, the view, when it was
 * saved and the figure style drawn. Any of them changed, the render is taken again.
 */
export function bareEarthKey(parts: {
  sceneKey: string
  viewId: string
  savedAt: number | string
  styleId: string
}): string {
  return ['bare-earth', parts.sceneKey, parts.viewId, parts.savedAt, parts.styleId].join('|')
}

/** The caption a bare-earth render prints. */
export function bareEarthCaption(view: string, frame: string, style: string): string {
  return `Bare earth: the road view from ${view}, framed as its analysis figure (${frame}), drawn after harvest without trees in ${style}.`
}

/** Why a view has no bare-earth render, as the report's notes say after "<view>: no bare-earth render: ". */
export const BARE_EARTH_ABSENT = {
  noPose: 'its camera was not kept, so it cannot be framed',
  elsewhere:
    'the view was saved at another place and the road view draws only where you stand: capture it again, or save it again standing there',
  roadViewClosed: 'the road view was closed: open it and build the report again',
  terrainLoading: 'the road view’s terrain was still loading',
  notFramed: 'it could not be framed (no terrain under the view yet)',
  lookNotShown: 'the road view did not switch to the bare-earth look in time',
  leftSite: 'the site changed before it was taken',
} as const

/** A note naming a view's missing bare-earth render and why. */
export function bareEarthAbsentNote(view: string, reason: string): string {
  return `${view}: no bare-earth render: ${reason}.`
}
