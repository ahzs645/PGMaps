/**
 * Rings and lines of the absolute SVG paths the geography is stored as, in the path's own units.
 * No DOM or network access.
 */
type Point = [number, number]

/** Rings of an absolute SVG path (`M L H V C Z`); cubic segments are flattened to 12 lines each. */
export function svgPathRings(d: string): Point[][] {
  return svgSubpaths(d, 3)
}

/** The open lines of an absolute SVG path, as `svgPathRings` reads them, kept from two points. */
export function svgPathLines(d: string): Point[][] {
  return svgSubpaths(d, 2)
}

function svgSubpaths(d: string, fewest: number): Point[][] {
  const rings: Point[][] = []
  let ring: Point[] = []
  let current: Point = [0, 0]
  const tokens = d.match(/[MLHVCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  let command = ''
  let i = 0
  const number = () => Number(tokens[i++])
  const close = () => {
    if (ring.length >= fewest) rings.push(ring)
    ring = []
  }
  while (i < tokens.length) {
    if (/^[MLHVCZ]$/i.test(tokens[i])) command = tokens[i++].toUpperCase()
    if (command === 'Z') {
      close()
      command = ''
      continue
    }
    if (command === 'M') {
      close()
      current = [number(), number()]
      ring.push(current)
      command = 'L'
    } else if (command === 'L') {
      current = [number(), number()]
      ring.push(current)
    } else if (command === 'H') {
      current = [number(), current[1]]
      ring.push(current)
    } else if (command === 'V') {
      current = [current[0], number()]
      ring.push(current)
    } else if (command === 'C') {
      const [a, b, c]: Point[] = [
        [number(), number()],
        [number(), number()],
        [number(), number()],
      ]
      const start = current
      for (let k = 1; k <= 12; k++) {
        const t = k / 12
        const u = 1 - t
        ring.push([
          u * u * u * start[0] + 3 * u * u * t * a[0] + 3 * u * t * t * b[0] + t * t * t * c[0],
          u * u * u * start[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t * t * t * c[1],
        ])
      }
      current = c
    } else i++
  }
  close()
  return rings
}
