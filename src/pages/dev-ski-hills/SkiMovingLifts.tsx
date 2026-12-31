import { useMemo } from 'react'
import { CARRIER_IMAGES, carrierFeatures, clockSpeed, runningLifts } from './liftCarriers'
import { drawing } from './mapSigns'
import { LIFT_COLOR, movingLifts, type SkiHill } from './skiHill'
import { width } from './trailPaint'
import { useMovingMarks, type MovingMarks } from './useMovingMarks'

/** Each hangs from the rope, which passes through the middle of its picture. */
const outlined = (paint: (ctx: CanvasRenderingContext2D) => void) =>
  drawing(16, 16, (ctx) => {
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const [color, more] of [
      ['#fff', 2.6],
      [LIFT_COLOR, 0],
    ] as const) {
      ctx.strokeStyle = ctx.fillStyle = color
      ctx.lineWidth = 1.5 + more
      paint(ctx)
    }
  })
const cabin = () => {
  const canvas = outlined((ctx) => {
    ctx.beginPath()
    ctx.moveTo(8, 2.5)
    ctx.lineTo(8, 5)
    ctx.roundRect(3.5, 5, 9, 8, 2)
    ctx.stroke()
    ctx.fill()
  })
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(5, 6.6, 2.4, 2.8)
    ctx.fillRect(8.6, 6.6, 2.4, 2.8)
  }
  return canvas
}
const chair = () =>
  outlined((ctx) => {
    ctx.beginPath()
    ctx.moveTo(8, 2.5)
    ctx.lineTo(8, 7)
    ctx.moveTo(4, 7)
    ctx.lineTo(12, 7)
    ctx.moveTo(4, 7)
    ctx.lineTo(4, 11.5)
    ctx.lineTo(12, 11.5)
    ctx.lineTo(12, 7)
    ctx.stroke()
  })
const bar = () =>
  outlined((ctx) => {
    ctx.beginPath()
    ctx.moveTo(8, 3)
    ctx.lineTo(8, 11.5)
    ctx.moveTo(5, 11.5)
    ctx.lineTo(11, 11.5)
    ctx.stroke()
  })
const IMAGES = { [CARRIER_IMAGES.gondola]: cabin, [CARRIER_IMAGES.chair]: chair, [CARRIER_IMAGES.surface]: bar }

/** The chairs, cabins and bars going round on the hill's lifts. Mounted after `SkiMapLayers`, on either map. */
export function SkiMovingLifts({ hill, onPicture }: { hill: SkiHill; onPicture: boolean }) {
  const marks = useMemo((): MovingMarks | null => {
    const lifts = runningLifts(movingLifts(hill), onPicture)
    if (!lifts.length) return null
    return {
      id: 'ski-carriers',
      images: IMAGES,
      size: width(0.75, 1.15),
      features: (clock, project) => carrierFeatures(lifts, clock, project),
      speed: (project) => clockSpeed(lifts, project),
    }
  }, [hill, onPicture])
  useMovingMarks(marks)
  return null
}
