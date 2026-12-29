import { useMemo } from 'react'
import { skiedRuns, skierFeatures, SKIER_IMAGES, skiersSpeed } from './mapSkiers'
import { drawing } from './mapSigns'
import type { RunReport } from './runReport'
import type { SkiHill } from './skiHill'
import { width } from './trailPaint'
import { useMovingMarks, type MovingMarks } from './useMovingMarks'

/** Bent at the knee over two skis, with a white line round them to stand out from the snow and the run's colour. */
const skier = (jacket: string) => () =>
  drawing(16, 16, (ctx) => {
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const paths: Array<[string, number, Array<[number, number]>]> = [
      [
        '#26313f',
        1.3,
        [
          [2.5, 12.6],
          [12.8, 14.4],
        ],
      ],
      [
        '#26313f',
        2.1,
        [
          [7, 12.7],
          [9.4, 10.2],
          [6.6, 8.2],
        ],
      ],
      [
        jacket,
        3,
        [
          [6.8, 7.8],
          [9, 4.9],
        ],
      ],
      [
        '#26313f',
        1,
        [
          [9.4, 6.2],
          [12.2, 7.4],
          [11, 11.4],
        ],
      ],
    ]
    const stroke = (points: Array<[number, number]>) => {
      ctx.beginPath()
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.stroke()
    }
    const head = (radius: number) => {
      ctx.beginPath()
      ctx.arc(10.3, 2.9, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = ctx.fillStyle = '#fff'
    for (const [, wide, points] of paths) {
      ctx.lineWidth = wide + 1.8
      stroke(points)
    }
    head(2.5)
    for (const [color, wide, points] of paths) {
      ctx.strokeStyle = color
      ctx.lineWidth = wide
      stroke(points)
    }
    ctx.fillStyle = '#26313f'
    head(1.6)
  })
const IMAGES = Object.fromEntries(Object.entries(SKIER_IMAGES).map(([id, jacket]) => [id, skier(jacket)]))

/** Made-up skiers coming down the hill's runs. Mounted after `SkiMapLayers`, on either map. */
export function SkiMapSkiers({
  hill,
  report,
  onPicture,
}: {
  hill: SkiHill
  report: RunReport | null
  onPicture: boolean
}) {
  const marks = useMemo((): MovingMarks | null => {
    const runs = skiedRuns(hill, report, onPicture)
    if (!runs.length) return null
    return {
      id: 'ski-skiers',
      images: IMAGES,
      size: width(0.8, 1.2),
      features: (clock, project) => skierFeatures(runs, clock, project),
      speed: (project) => skiersSpeed(runs, project),
    }
  }, [hill, report, onPicture])
  useMovingMarks(marks)
  return null
}
