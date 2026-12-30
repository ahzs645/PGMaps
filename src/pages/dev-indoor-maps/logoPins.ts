import pins from './logo-pins.json'

/**
 * Logos whose pin is an oval in place of a circle, with the logo's own width and height: a logo that is an oval itself
 * was small and lost in a round pin. Lists, the map and the labels over rooms use the same shape.
 */
const shapes: Readonly<Record<string, { width: number; height: number } | undefined>> = pins

/** Whether a logo has an oval of its own. */
export const isOval = (logo: string | undefined) => !!logo && !!shapes[logo]

/** How large a logo's pin is, taking as much of the map as a round one of `across` pixels. */
export function pinSize(logo: string | undefined, across: number) {
  const shape = logo && shapes[logo]
  if (!shape) return { width: across, height: across }
  const long = Math.sqrt(shape.height / shape.width)
  return { width: Math.round(across / long), height: Math.round(across * long) }
}

/** The largest oval of a logo's shape in a square, or the whole square. */
export function pinWithin(logo: string | undefined, side: number) {
  const shape = logo && shapes[logo]
  if (!shape) return { width: side, height: side }
  const most = Math.max(shape.width, shape.height)
  return { width: (side * shape.width) / most, height: (side * shape.height) / most }
}
