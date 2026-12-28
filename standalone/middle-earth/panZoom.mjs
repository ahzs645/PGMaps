/* global document, innerWidth, innerHeight, performance, setTimeout, WheelEvent */

// Input times from the 08:48:18 recording, in milliseconds. The trace omits
// pointer coordinates and wheel deltas. Paths are estimates from its frames.
// The last two drags have no screenshots, so their distances are test inputs.
const wheels = [
  2580, 2600, 2650, 2700, 2799, 3213, 3229, 3296, 5021, 5048, 5092, 5130, 5591, 5623, 5657, 5689, 6221, 6248, 6280,
  6309, 6337,
]
const drags = [
  [312, 2309, 1330, 605, -477, 17],
  [3677, 4091, 1520, 720, -706, -148],
  [4490, 4773, 1200, 790, -232, -206],
  [7304, 9973, 1250, 700, -470, -230],
  [10745, 11733, 900, 650, 365, 120],
]
const duration = 12287
const phases = [
  ['all', 0, duration],
  ['ford', 312, 2309],
  ['out', 2580, 3677],
  ['shortDrags', 3677, 5021],
  ['in', 5021, 7304],
  ['longDrag', 7304, 9973],
  ['lastDrag', 10745, 11733],
]
export async function panZoom(page) {
  // Start beside Sarn Ford. Solve for the pointer that will put the
  // requested sheet coordinate in the centre at 8x.
  await page.evaluate(() => {
    const data = document.querySelector('.sheet').dataset
    const [x, y] = data.centre.split(',').map(Number)
    const z = Number(data.scale)
    const k = 1 / z - 1 / 8
    document.querySelector('.maplibregl-canvas').dispatchEvent(
      new WheelEvent('wheel', {
        cancelable: true,
        bubbles: true,
        deltaY: -Math.log(8 / z) / 0.0024,
        clientX: innerWidth / 2 + (693.4 - x) / k,
        clientY: innerHeight / 2 + (386.9 - y) / k,
      }),
    )
  })
  await page.waitForTimeout(1500)
  await page.locator('.sheet[data-terrain="ready"]').waitFor()
  const session = await page.context().newCDPSession(page)
  const draws = []
  let origin
  session.on('Tracing.dataCollected', ({ value }) => {
    for (const event of value) {
      if (event.name === 'DrawFrame') draws.push(event.ts)
      if (event.name === 'survey-motion') origin = event.ts
    }
  })
  await session.send('Tracing.start', {
    categories: 'disabled-by-default-devtools.timeline.frame,blink.user_timing',
    transferMode: 'ReportEvents',
  })
  const start = performance.now()
  const waitUntil = (ms) => page.waitForTimeout(Math.max(0, start + ms - performance.now()))
  await page.evaluate((times) => {
    performance.mark('survey-motion')
    const canvas = document.querySelector('.maplibregl-canvas')
    const data = document.querySelector('.sheet').dataset
    const log = (globalThis.motionSample = { count: 0, positions: [] })
    for (const t of times)
      setTimeout(() => {
        const out = t < 4000
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            cancelable: true,
            bubbles: true,
            deltaY: out ? 84 : -84,
            clientX: out ? 1332 : 943,
            clientY: out ? 196 : 530,
          }),
        )
        log.count++
      }, t)
    for (const t of [200, 2450, 3640, 4400, 4970, 7220, 10350, 12120])
      setTimeout(() => log.positions.push({ t, centre: data.centre, scale: Number(data.scale) }), t)
  }, wheels)
  for (const [from, to, x, y, dx, dy] of drags) {
    await waitUntil(from - 55)
    await page.mouse.move(x, y)
    await waitUntil(from)
    await page.mouse.down()
    // Sample by elapsed time instead of stretching a drag on slower machines.
    let fraction = 0
    while (fraction < 1) {
      await page.waitForTimeout(10)
      const t = Math.min(1, (performance.now() - start - from) / (to - from - 60))
      fraction = t * t * (3 - 2 * t)
      await page.mouse.move(x + dx * fraction, y + dy * fraction)
    }
    await waitUntil(to)
    await page.mouse.up()
  }
  await waitUntil(duration + 100)
  const result = await page.evaluate(() => globalThis.motionSample)
  const done = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve))
  await session.send('Tracing.end')
  await done
  if (origin === undefined || result.count !== wheels.length || result.positions.length !== 8)
    throw Error('Incomplete pan and zoom replay')
  const scales = result.positions.map((p) => p.scale)
  if (
    Math.abs(scales[0] - 8) > 0.01 ||
    scales[4] >= scales[0] ||
    scales[5] <= scales[4] ||
    result.positions[0].centre === result.positions[1].centre
  )
    throw Error('Camera did not follow replay inputs')
  const times = draws.map((t) => (t - origin) / 1000).sort((a, b) => a - b)
  result.phases = phases.map(([name, from, to]) => {
    const points = times.filter((t) => t >= from && t < to)
    if (points.length < 2) throw Error('Insufficient draws for ' + name)
    const gaps = points
      .slice(1)
      .map((t, i) => t - points[i])
      .sort((a, b) => a - b)
    const percentile = (p) => gaps[Math.floor(gaps.length * p)]
    return { name, draws: points.length, drawMedian: percentile(0.5), drawP95: percentile(0.95) }
  })
  return result
}
