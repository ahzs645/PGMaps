/** One-term radial model. The signed fraction is displacement at the half
 * diagonal, independent of the image size or crop aspect ratio. The clamp
 * keeps points well outside the frame from folding into the visible area. */
export const maxRadial = 0.08
export const radialRadiusSquared = 1.5625
export function radialFactor(squared: number, radial = 0) {
  return 1 + radial * Math.min(radialRadiusSquared, squared)
}
// Invert rd = r(1 + k r²) on the monotonic branch for points in the image.
export function undoRadial(squared: number, radial = 0) {
  if (!radial) return 1
  let scale = 1
  for (let i = 0; i < 5; i++) {
    const term = radial * squared * scale * scale
    scale -= (scale * (1 + term) - 1) / (1 + 3 * term)
  }
  return scale
}
export function correctedSkyline(
  line: ReadonlyArray<{ x: number; y: number } | null>,
  width: number,
  height: number,
  radial: number,
) {
  const cx = width / 2,
    cy = height / 2
  return line.map((p) => {
    if (!p) return null
    const x = p.x - cx,
      y = p.y - cy,
      scale = undoRadial((x * x + y * y) / (cx * cx + cy * cy), radial)
    return { x: cx + x * scale, y: cy + y * scale }
  })
}
