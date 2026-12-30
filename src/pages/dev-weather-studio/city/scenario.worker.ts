import { cityRain } from './rain'
import type { CityRequest, Simulation } from './scenario'
import { createStreamlines } from './streamlines'
import { cityWind } from './wind'

self.onmessage = ({ data }: MessageEvent<CityRequest>) => {
  if (data.mode === 'rain') {
    const frames = cityRain(data.grid, data.rain, data.loss)
    self.postMessage({ mode: 'rain', frames } satisfies Simulation, { transfer: frames.map((f) => f.depth.buffer) })
  } else {
    const wind = cityWind(data.grid, data.direction)
    const paths = createStreamlines(data.grid, wind)
    self.postMessage({ mode: 'wind', wind, paths } satisfies Simulation)
  }
}
