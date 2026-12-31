import type { Project } from '../model'
import { distanceText } from '../model'
import { clockText, degrees, type SolarDay } from '../sun'

/** A vertical reference object over level ground. No terrain, canopy or nearby obstructions. */
export function shadowLength(height: number, altitude: number) {
  return altitude > 0 ? height / Math.tan(altitude * degrees) : null
}
export function profile(
  c: CanvasRenderingContext2D,
  p: Project,
  day: SolarDay,
  times: number[],
  rect: { left: number; top: number; width: number; height: number; k: number },
) {
  const { left, top, width, height, k } = rect
  const { ink } = p.style
  const l = left + 38 * k,
    r = left + width - 18 * k
  const x = (time: number) => l + (time / 1440) * (r - l)
  const baseline = top + height - 26 * k
  const peak = top + 51 * k
  const max = Math.min(90, Math.max(30, Math.ceil((day.at(day.noonMinute).altitude + 5) / 15) * 15))
  const y = (alt: number) => baseline - ((baseline - peak) * Math.max(0, alt)) / max
  const font = (n: number, w = 520) => {
    c.font = w + ' ' + n * k + 'px system-ui'
  }
  const line = (u: number, v: number, a: number, b: number, colour: string) => {
    c.beginPath()
    c.moveTo(u, v)
    c.lineTo(a, b)
    c.strokeStyle = colour
    c.stroke()
  }
  c.save()
  c.lineWidth = k
  c.textAlign = 'left'
  c.fillStyle = ink.text
  c.textBaseline = 'middle'
  font(14, 700)
  c.fillText('SOLAR ALTITUDE', left, top + 13 * k)
  c.textAlign = 'right'
  font(13)
  c.fillText('Local time    /    ' + p.clock.date, left + width, top + 13 * k)
  font(12)
  for (let tick = 0; tick <= max; tick += 15) {
    line(l, y(tick), r, y(tick), ink.text + '27')
    c.fillText(tick + '°', l - 10 * k, y(tick))
  }
  c.textAlign = 'center'
  for (let tick = 0; tick <= 24; tick += 3) {
    const at = x(tick * 60)
    line(at, peak, at, baseline, ink.text + '22')
    c.fillText(String(tick).padStart(2, '0') + ':00', at, baseline + 16 * k)
  }
  c.beginPath()
  c.moveTo(l, baseline)
  for (let t = 0; t < 1440; t += 10) c.lineTo(x(t), y(day.at(t).altitude))
  c.lineTo(r, y(day.at(1439).altitude))
  c.lineTo(r, baseline)
  c.closePath()
  const fill = c.createLinearGradient(0, peak, 0, baseline)
  fill.addColorStop(0, ink.sky + '69')
  fill.addColorStop(1, ink.sky + '0a')
  c.fillStyle = fill
  c.fill()
  c.lineWidth = 2 * k
  c.strokeStyle = ink.path
  c.stroke()
  for (const t of times) {
    const u = x(t),
      v = y(day.at(t).altitude)
    c.lineWidth = k * 1.2
    c.setLineDash([k * 3, k * 3])
    line(u, v, u, baseline, ink.sun)
    c.setLineDash([])
    c.beginPath()
    c.arc(u, v, 5 * k, 0, 2 * Math.PI)
    c.fillStyle = ink.sun
    c.fill()
    c.strokeStyle = ink.paper
    c.stroke()
    font(13, 650)
    c.fillStyle = ink.text
    c.fillText(clockText(t), u, v - 15 * k)
  }
  c.restore()
}
export function shadowNote(p: Project, altitude: number) {
  const height = p.units === 'ft' ? 30 * 0.3048 : 10
  const length = shadowLength(height, altitude)
  return length === null
    ? 'No direct sunlight'
    : 'Level ground    /    ' +
        distanceText(height, p.units) +
        ' pole    →    ' +
        distanceText(length, p.units) +
        ' shadow'
}
