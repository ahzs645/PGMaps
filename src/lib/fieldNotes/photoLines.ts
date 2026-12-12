/** Straight-line range from the camera. Shared by the feature checks, photo layers and 3D scene. */
export const PHOTO_LINE_FADE = { startMeters: 1000, halfAfterMeters: 2500, minimum: 0.12 } as const

export function photoLineOpacity(rangeMeters: number): number {
  const { startMeters, halfAfterMeters, minimum } = PHOTO_LINE_FADE
  const distance = Math.max(0, rangeMeters - startMeters) / halfAfterMeters
  return Math.max(minimum, 1 / (1 + distance * distance))
}
