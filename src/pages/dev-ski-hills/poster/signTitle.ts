/// <reference lib="webworker" />
import type { Box, Pen, Point } from './pen'

/** An original mountain and the hill's name, in place of third-party branding. */
export function mountainTitle(pen: Pen, name: string, { x, y, w, h }: Box) {
  const dark = '#103348'
  const blue = '#19708c'
  const white = '#ffffff'
  const middle = x + w / 2
  const on = (p: Point[]): Point[] => p.map(([a, b]) => [middle + a, y + b])
  const peaks = on([
    [-210, 176],
    [-121, 68],
    [-86, 96],
    [-24, 9],
    [42, 95],
    [97, 47],
    [209, 176],
  ])
  pen.stroke(peaks, white, 22)
  pen.fill(peaks, dark)
  pen.fill(
    on([
      [-175, 162],
      [-117, 88],
      [-89, 115],
      [-108, 111],
      [-137, 156],
    ]),
    blue,
  )
  pen.fill(
    on([
      [-121, 86],
      [-148, 120],
      [-116, 106],
      [-92, 119],
    ]),
    white,
  )
  pen.fill(
    on([
      [-118, 174],
      [-25, 30],
      [-35, 99],
      [-17, 91],
      [-66, 174],
    ]),
    blue,
  )
  pen.fill(
    on([
      [-25, 30],
      [-71, 101],
      [-39, 81],
      [-28, 95],
      [-18, 71],
      [16, 91],
    ]),
    white,
  )
  pen.fill(
    on([
      [16, 157],
      [96, 68],
      [75, 121],
      [93, 113],
      [65, 161],
    ]),
    blue,
  )
  pen.fill(
    on([
      [96, 68],
      [55, 113],
      [92, 94],
      [119, 109],
    ]),
    white,
  )
  // A bank of snow under the peaks.
  pen.fill(
    on([
      [-212, 174],
      [-76, 154],
      [5, 159],
      [115, 143],
      [213, 174],
      [213, 180],
      [-212, 180],
    ]),
    white,
  )
  const words = name.toUpperCase().split(/\s+/)
  const at = Math.ceil(words.length / 2)
  const top = words.slice(0, at).join(' ')
  const foot = words.slice(at).join(' ')
  const fitted = (text: string, size: number) => Math.min(size, (w * size) / Math.max(1, pen.width(text, size)))
  const big = fitted(top, 125)
  pen.write(top, middle, y + 238, big, dark, 5, 'center')
  if (foot) pen.write(foot, middle, y + 240 + big * 0.48 + 37, fitted(foot, 62), dark, 3, 'center')
  else
    pen.stroke(
      [
        [x + 55, y + h - 80],
        [x + w - 55, y + h - 80],
      ],
      white,
      4,
    )
}
