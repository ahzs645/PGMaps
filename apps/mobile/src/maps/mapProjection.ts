import type { Pixel, Point } from '@/maps/pgdata/lib/transitiveBundling'
export function projection(zoom: number) {
  const size = 512 * 2 ** zoom
  const rad = Math.PI / 180
  const project = ([lon, lat]: Point) => ({
    x: (size * (lon + 180)) / 360,
    y: size * (0.5 - Math.asinh(Math.tan(lat * rad)) / (2 * Math.PI)),
  })
  const unproject = ({ x, y }: Pixel): Point => [
    (x * 360) / size - 180,
    Math.atan(Math.sinh((0.5 - y / size) * 2 * Math.PI)) / rad,
  ]
  return { size, project, unproject }
}
