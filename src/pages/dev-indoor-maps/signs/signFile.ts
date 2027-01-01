/** A sign design as an SVG file for a drawing program, in millimetres. `svgShapes.ts` reads one back. No DOM. */
import polygonClipping from 'polygon-clipping'
import { escapeXml } from '@/lib/escapeXml'
import { layersOf, type Patch, type SignDesign, type Spot } from './signArt'
import { drawingOf, ring } from './signSvg'

/** The group of the boards, the posts and the frame, which are built and not painted: they are not read back. */
export const BOARDS = 'boards'

/** The strips of a letter as one outline. */
function joined(patches: readonly Patch[]) {
  const [first, ...rest] = patches.map(({ outline, holes = [] }) => [outline, ...holes])
  return polygonClipping
    .union(first, ...rest)
    .flatMap((polygon) => polygon.map((loop) => ring(loop.slice(0, -1) as Spot[])))
    .join('')
}
export function designSvg(design: SignDesign, says?: readonly string[]) {
  const { box, parts } = drawingOf(design, says)
  const path = (d: string, fill: string, name?: string) =>
    `<path fill="${fill}" d="${d}"${name ? `><title>${escapeXml(name)}</title></path>` : '/>'}`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map((v) => Math.round(v * 10) / 10).join(' ')}" width="${Math.round(box[2] * 10) / 10}mm" height="${Math.round(box[3] * 10) / 10}mm">`,
    `<title>${escapeXml(design.name)}</title>`,
    `<g id="${BOARDS}">`,
    ...parts
      .filter(({ item }) => item === undefined)
      .map(({ d, fill, block }) => path(d, fill, block === undefined ? undefined : design.blocks?.[block].name)),
    '</g>',
    ...layersOf(design, says).flatMap(({ item, patches }) =>
      patches.length ? path(joined(patches), item.fill, item.type === 'text' ? item.text : item.name) : [],
    ),
    '</svg>',
    '',
  ].join('\n')
}
