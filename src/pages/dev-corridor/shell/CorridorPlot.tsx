import type { ComponentProps } from 'react'
import { SectionPlot, type Layer, type Rule } from '@/lib/section'
import { lightPictureColour, usePictureLight } from '@/lib/theme/picture'

type PlotProps = ComponentProps<typeof SectionPlot>

/** The axes and labels, in the page's own colours. */
const ink = {
  text: 'hsl(var(--muted-foreground))',
  grid: 'hsl(var(--foreground))',
  gridOpacity: 0.12,
  halo: 'hsl(var(--card))',
}
// A fill picked to sit just above black would be a black slab on white.
const DARK_FILL = /^#[0-3][\da-f][0-3][\da-f][0-4][\da-f]$/i

/** A chart's colours for a light page: its colour for paper where it has one, or else its own, darkened. */
export function lightLayer(layer: Layer): Layer {
  const { color, print } = layer
  if (!color) return layer
  if (layer.kind === 'area') return DARK_FILL.test(color) ? { ...layer, color: '#d3dade' } : layer
  return { ...layer, color: print ?? lightPictureColour(color) }
}
const lightMark = <T extends { color?: string; print?: string }>(mark: T): T =>
  mark.color ? { ...mark, color: mark.print ?? lightPictureColour(mark.color) } : mark

/** The graph every Corridor view draws. Its layers name a colour for the dark page, and `print` for a light one. */
export function CorridorPlot({ layers, rules, notes, readings, ...rest }: PlotProps) {
  const light = usePictureLight()
  return (
    <SectionPlot
      ink={ink}
      {...rest}
      layers={light ? layers.map(lightLayer) : layers}
      rules={light ? rules?.map((rule: Rule) => lightMark(rule)) : rules}
      notes={light ? notes?.map((note) => lightMark(note)) : notes}
      readings={
        light && readings
          ? (stop) => readings(stop).map((dot) => ({ ...dot, color: lightPictureColour(dot.color) }))
          : readings
      }
    />
  )
}
