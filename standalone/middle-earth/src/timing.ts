import { cameraCentre, clamp, distance, home, lngLat, zoom, type View, type Chapter } from './model'
import type { StoryStep } from '@pgmaps/geo-toolkit/map'

// The camera and the party have separate clocks. Distance in pixels uses
// the geometric mean of the starting and ending scales.
export function travelTime(from: View, to: View, kind: 'stop' | 'jump' | 'advance') {
  const dx = Math.abs(from.at[0] - to.at[0]),
    dy = Math.abs(from.at[1] - to.at[1])
  const d = distance(from.at, to.at)
  const scale = Math.sqrt(from.scale * to.scale)
  const zoomChange = Math.abs(Math.log(to.scale / from.scale))
  const { width, height } = to
  const outside = dx * from.scale > width / 2 || dy * from.scale > height / 2
  const wide = Math.max(home(width, height).scale, (0.8 * Math.min(width, height)) / Math.max(d, 1e-6))
  const dip = outside && kind !== 'advance' ? Math.max(0, Math.log(scale / wide)) : 0
  if (kind === 'stop')
    return dip > 0.05
      ? clamp(1150 + 650 * dip, 1150, 2600)
      : clamp(520 + 0.55 * d * scale + 380 * zoomChange, 560, 1400)
  return clamp(1300 + (500 * d * scale) / width + 450 * zoomChange + 700 * dip, 1400, 3400)
}
const camera = (v: View) => ({ center: lngLat(v.at), zoom: zoom(v.scale) })
export function chapterTiming(from: View, to: View, chapter: Chapter, sequential: boolean, still: boolean) {
  const arrive = travelTime(from, to, sequential ? 'advance' : 'jump')
  const start = sequential ? 0.55 * arrive : arrive + 252
  const duration = chapter.roadLength > 0 ? clamp((chapter.roadLength * to.scale * 1000) / 105, 4200, 10500) : 1
  const scene = sequential && !still ? chapter.scene : undefined
  const fraction = scene?.u ?? 1
  const pause = start + duration * fraction
  const steps: StoryStep[] = [{ durationMs: Math.min(arrive, pause), camera: camera(to) }]
  if (pause > arrive) steps.push({ durationMs: pause - arrive })
  let resume = pause
  if (scene) {
    const detail = { ...to, at: cameraCentre(scene.at, scene.z, to.width, true), scale: scene.z }
    const approach = travelTime(to, detail, 'jump')
    steps.push({ durationMs: approach, camera: camera(detail) })
    if (fraction < 1) {
      const back = travelTime(detail, to, 'jump')
      steps.push({ durationMs: 4500 }, { durationMs: back, camera: camera(to) })
      resume = pause + approach + 4500 + back * 0.55
      const remainder = duration * (1 - fraction) - back * 0.45
      if (remainder > 0) steps.push({ durationMs: remainder })
    }
  }
  function progressAt(ms: number) {
    if (still || ms >= resume + duration * (1 - fraction) - 1e-7) return 1
    if (ms >= pause) return fraction + Math.max(0, ms - resume) / duration
    return clamp((ms - start) / duration)
  }
  return { steps, progressAt, arrive, pause, resume, start, duration }
}
