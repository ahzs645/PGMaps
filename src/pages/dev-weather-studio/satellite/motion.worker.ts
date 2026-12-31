import { analyzePatterns, type MotionPair } from './motion'

// A worker belongs to one opened pair. Switching scans can cancel the
// search immediately without detaching either grid from the 3D renderer.
self.onmessage = ({ data }: MessageEvent<MotionPair>) => {
  self.postMessage(analyzePatterns(data))
}
