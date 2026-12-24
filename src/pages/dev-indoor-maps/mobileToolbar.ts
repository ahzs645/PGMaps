// The shared toolbar floats over the canvas. Only controls and the area
// reserved for fitting features need to clear it.
export const belowToolbar = { marginTop: 'var(--map-mobile-toolbar-height, 0px)' }

export function cameraTop(container: HTMLElement, pixels: number, fraction: number) {
  const inset = parseFloat(getComputedStyle(container).getPropertyValue('--map-mobile-toolbar-height')) || 0
  const available = Math.max(0, container.clientHeight - inset)
  return Math.min(container.clientHeight * 0.48, inset + Math.min(pixels, available * fraction))
}

/** A phone held sideways. The same height is written out in the classes that depend on it. */
export const SHORT = '(max-height: 500px)'

/** One surface for the controls over the map's top-left corner, as its zoom and Layers buttons have. */
export const mapControl = 'rounded-lg border border-input bg-background shadow-md'
/** The same with options in it. A touch screen would make each option 40 px tall and the frame 50, over buttons of
 * 36. This keeps the height it has with a mouse, and each option takes a tap over 44 px. */
export const mapOptions =
  mapControl +
  ' touch:[&>button]:relative touch:[&>button]:min-h-0 touch:[&>button]:before:absolute touch:[&>button]:before:-inset-y-2 touch:[&>button]:before:inset-x-0'
