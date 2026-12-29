import { withBase } from '@/lib/dataUrl'

// Times refer to the accelerated OptiRiver clip. Positions are aligned to the
// north-up OpenFreeMap illustration (1120 × 640 units, about 29 m per unit).
// Seconds, depth below LAT (m), level above LAT (m), knots, heading (°), east, south.
const observations = [
  [0, 15.6, 3.9, 12.1, 167, 417.93, 89.17],
  [0.5, 16.7, 3.9, 11.9, 167, 421.8, 104.89],
  [1, 18.7, 4, 12.2, 163, 426.44, 119.08],
  [1.5, 20.3, 4, 12.4, 156, 433.4, 134.04],
  [2, 21.7, 4, 12.6, 148, 440.37, 148.23],
  [2.5, 21.4, 4.1, 12.1, 122, 452.75, 160.5],
  [3, 16.6, 4.1, 12.1, 118, 466.3, 168.94],
  [3.5, 15.2, 4.1, 12.1, 118, 481.39, 176.61],
  [4, 15.6, 4.1, 12.2, 118, 496.1, 183.9],
  [4.5, 15.6, 4.2, 12.2, 120, 510.81, 191.56],
  [5, 15.4, 4.2, 12.1, 131, 524.35, 200.77],
  [5.5, 15.3, 4.2, 11.9, 148, 534.8, 212.27],
  [6, 17.4, 4.2, 12.3, 154, 542.93, 225.7],
  [6.5, 17.1, 4.3, 12.4, 163, 549.5, 240.65],
  [7, 15.3, 4.3, 12.1, 184, 553.38, 256.38],
  [7.5, 15.6, 4.3, 12.5, 180, 553.38, 272.48],
  [8, 15.2, 4.4, 12.7, 189, 551.83, 288.97],
  [8.5, 15.8, 4.4, 12.7, 189, 550.67, 305.46],
  [9, 15.4, 4.4, 12.5, 176, 550.28, 321.95],
  [9.5, 15.7, 4.4, 12, 166, 552.6, 338.83],
  [10, 15.8, 4.5, 12.5, 163, 556.86, 354.17],
  [10.5, 15.9, 4.5, 12.5, 150, 563.82, 369.13],
  [11, 15.4, 4.5, 12.3, 125, 575.05, 381.78],
  [11.5, 15.2, 4.6, 12.8, 119, 588.59, 390.99],
  [12, 12.6, 4.6, 13.2, 114, 603.68, 398.65],
  [12.5, 11.7, 4.6, 13.3, 111, 620.33, 406.32],
  [13, 11.9, 4.7, 13.4, 113, 636.97, 412.46],
  [13.5, 11.2, 4.7, 13.3, 123, 652.45, 419.75],
  [14, 13.1, 4.7, 13, 151, 665.61, 430.87],
  [14.5, 14.3, 4.8, 12.6, 176, 672.18, 446.21],
  [15, 22.5, 4.8, 12.3, 206, 670.64, 461.93],
  [15.5, 12.3, 4.8, 11.8, 231, 660.19, 475.26],
  [16, 12.8, 4.9, 11.1, 235, 647.42, 487.01],
  [16.5, 13.5, 4.9, 9.2, 233, 637.35, 496.37],
  [17, 13.7, 5, 7.5, 228, 629.61, 503.68],
  [17.5, 13.5, 5, 6.3, 230, 623.42, 509.31],
  [18, 14.3, 5.1, 5, 245, 618.39, 513.62],
  [18.5, 13.1, 5.1, 4, 245, 613.75, 516.6],
  [19, 14, 5.2, 3.8, 244, 609.49, 518.26],
  [19.5, 15.1, 5.3, 3.9, 251, 605.23, 519.76],
  [20, 15.4, 5.3, 4, 254, 600.2, 521.91],
  [20.5, 14.3, 5.4, 4.1, 259, 594.78, 522.81],
  [21, 13, 5.5, 3.6, 265, 589.75, 523.29],
  [21.5, 12.9, 5.5, 3.1, 265, 585.11, 524.06],
  [22, 12.2, 5.6, 2.5, 268, 581.63, 524.44],
  [22.5, 12.3, 5.6, 2.1, 268, 578.53, 524.83],
  [23, 15.8, 5.7, 1.9, 270, 575.82, 525.21],
  [23.5, 15.8, 5.7, 1.6, 270, 573.11, 525.21],
  [24, 15.8, 5.8, 1.3, 269, 571.18, 525.21],
  [24.5, 15.8, 5.8, 0.4, 274, 570.21, 525.21],
  [25, 15.8, 5.9, 0.1, 272, 569.82, 525.21],
  [25.5, 15.8, 5.9, 0.2, 272, 569.63, 525.21],
  [25.8, 15.8, 6, 0.4, 272, 569.44, 525.21],
]

// Additional depth samples where a half-second interval misses shoals or scour.
const soundings = [
  [1.7, 18],
  [1.9, 21.8],
  [2.1, 18.7],
  [2.3, 22.7],
  [2.4, 22.5],
  [2.8, 17.9],
  [11.6, 13.4],
  [11.8, 12.6],
  [12.3, 11.5],
  [12.9, 12.1],
  [13.3, 12.5],
  [13.6, 10.6],
  [13.9, 13.3],
  [14.2, 15.3],
  [14.4, 13.9],
  [14.7, 14.8],
  [14.8, 16.3],
  [14.9, 19.6],
  [15.1, 22.6],
  [15.2, 21.1],
  [15.3, 18.4],
  [15.4, 16.4],
  [15.6, 11.8],
  [22.4, 11.1],
  [22.7, 12.7],
  [22.8, 14.2],
  [22.9, 15.8],
]

export const DURATION = observations[observations.length - 1][0]
export const DRAUGHT = 5.9
export const BASEMAP = withBase('/media/voyage/scheldt.webp')
export const VIDEO = withBase('/media/voyage/scheldt.webm')

const depths = [...observations, ...soundings].sort((a, b) => a[0] - b[0])
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function sample(rows: number[][], time: number) {
  const end = rows.findIndex((row) => row[0] >= time)
  const i = Math.max(1, end)
  const a = rows[i - 1],
    b = rows[i]
  const fraction = (time - a[0]) / (b[0] - a[0])
  return (column: number) => {
    if (column < 5) return mix(a[column], b[column], fraction)
    // Cubic interpolation keeps the vessel turning smoothly between fixes.
    const previous = rows[Math.max(0, i - 2)][column],
      next = rows[Math.min(rows.length - 1, i + 1)][column]
    const start = a[column],
      end = b[column],
      t = fraction
    return mix(start, end, t * t * (3 - 2 * t)) + (t * (1 - t) * ((1 - t) * (end - previous) - t * (next - start))) / 2
  }
}

export function frameAt(seconds: number) {
  const time = Math.min(DURATION, Math.max(0, seconds))
  const value = sample(observations, time)
  return {
    time,
    depth: sample(depths, time)(1),
    level: value(2),
    speed: value(3),
    heading: value(4),
    x: value(5),
    y: value(6),
  }
}

export type Frame = ReturnType<typeof frameAt>
export const track = depths.map(([time]) => frameAt(time))
export const route = Array.from({ length: Math.round(DURATION * 10) + 1 }, (_, i) => frameAt(i / 10))

export function clearance({ level, depth }: Frame, draught: number) {
  return depth + level - draught
}

export function clock(seconds: number) {
  return '0:' + seconds.toFixed(1).padStart(4, '0')
}
