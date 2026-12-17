// The shared toolbar floats over the canvas. Only controls and the area
// reserved for fitting features need to clear it.
export const belowToolbar = { marginTop: 'var(--map-mobile-toolbar-height, 0px)' }

export function cameraTop(container: HTMLElement, pixels: number, fraction: number) {
  const inset = parseFloat(getComputedStyle(container).getPropertyValue('--map-mobile-toolbar-height')) || 0
  const available = Math.max(0, container.clientHeight - inset)
  return Math.min(container.clientHeight * 0.48, inset + Math.min(pixels, available * fraction))
}
