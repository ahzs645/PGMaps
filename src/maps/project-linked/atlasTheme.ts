import { lab } from 'd3'
import type { AtlasModel } from '../../../standalone/atlas/src/model'

// Keep the original hue family and every break. On paper-light maps, low
// values are pale and the high end carries the most ink.
export function lightRamp(colors: string[]) {
  return colors.map((_, i) => {
    const t = i / Math.max(1, colors.length - 1)
    const source = lab(colors[Math.round((0.8 - t * 0.43) * (colors.length - 1))])
    const chroma = 0.13 + 0.95 * Math.sin(t * Math.PI * 0.7)
    return lab(97 - 61 * t, source.a * chroma, source.b * chroma).formatHex()
  })
}

export function lightAtlas(model: AtlasModel): AtlasModel {
  const metrics = model.metrics.map((metric) => ({ ...metric, ramp: lightRamp(metric.ramp) }))
  return {
    ...model,
    metrics,
    makeScene: (camera, frame) => ({ ...model.makeScene(camera, frame), metrics, light: true }),
  }
}
