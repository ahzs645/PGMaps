import { useEffect, useRef } from 'react'
import type { ShrubGrid } from '@/lib/forestry/shrubs/findShrubs'

export type CellColour = (index: number) => readonly [number, number, number]

/** One value per cell as a picture, a pixel to the cell; outside the polygon is clear. */
export function GridPicture({ grid, colour, label }: { grid: ShrubGrid; colour: CellColour; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const image = context.createImageData(grid.width, grid.height)
    for (let index = 0; index < grid.inside.length; index += 1) {
      if (!grid.inside[index]) continue
      const [red, green, blue] = colour(index)
      image.data.set([red, green, blue, 255], index * 4)
    }
    context.putImageData(image, 0, 0)
  }, [grid, colour])
  return (
    <canvas
      ref={canvas}
      width={grid.width}
      height={grid.height}
      role="img"
      aria-label={label}
      className="mx-auto block max-h-[26rem] w-full object-contain [image-rendering:pixelated]"
    />
  )
}
