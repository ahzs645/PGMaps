import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseMiltonWind } from '../forecast/milton'
import { MarineReading } from './MarineReading'

const file = replayPath('gfs-milton-20241008.json.gz')
const run = parseMiltonWind(JSON.parse(gunzipSync(readFileSync(file)).toString()))
const frame = run.frame(Date.UTC(2024, 9, 8, 15))!
const point = { lng: -29, lat: 6 }

describe('Milton marine inspector', () => {
  it('shows the archived model cycle, exact valid hour, wind origin and scaled convergence', () => {
    const html = renderToStaticMarkup(<MarineReading frame={frame} point={point} />)
    expect(html).toContain('2024-10-08T12:00:00.000Z')
    expect(html).toContain('2024-10-08T15:00:00.000Z')
    expect(html).toContain('1° grid')
    expect(html).toContain('15 km/h')
    expect(html).toContain('E 80°')
    expect(html).toContain('+1.3')
    expect(html).toContain('×10⁻⁵ s⁻¹')
    expect(html).not.toContain('<button')
  })

  it('keeps coastal wind when convergence is unavailable and leaves land unsampled', () => {
    const coast = renderToStaticMarkup(<MarineReading frame={frame} point={{ lng: -84, lat: 23 }} units="imperial" />)
    expect(coast).toContain('19 mph')
    expect(coast).toContain('S 178°')
    expect(coast).toContain('Unavailable')
    expect(coast).not.toContain('NaN')
    const land = renderToStaticMarkup(<MarineReading frame={frame} point={{ lng: -101, lat: 19 }} />)
    expect(land).toContain('over water')
    expect(land).not.toContain('km/h')
  })

  it('preserves the negative sign and suppresses the direction of calm wind', () => {
    const still = new Float32Array(frame.u.length)
    const calm = { ...frame, u: still, v: still, convergence: new Float32Array(still.length).fill(-1.25) }
    const html = renderToStaticMarkup(<MarineReading frame={calm} point={point} />)
    expect(html).toContain('Calm')
    expect(html).toContain('-1.25')
    expect(html).not.toContain('NaN')
  })
})
