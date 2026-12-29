import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { blockRuleScripts, landingPoint, test } from './indoor-browser'

const folder = process.env.PGMAPS_INDOOR_FIELD || ''
test.skip(!folder, 'Use indoor:check:web -- --field with a local Expo export')
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
test.setTimeout(90_000)

/** Resolve the hashed entry and verify the actual assets listed by Metro for this platform. */
function exported(platform: string) {
  const www = join(folder, 'www.bundle')
  const entry = (extension: string, text: string) => {
    const matches = readdirSync(www).filter(
      (name) => name.endsWith(extension) && readFileSync(join(www, name), 'utf8').includes(text),
    )
    expect(matches, 'IndoorDOM ' + extension).toHaveLength(1)
    return matches[0]
  }
  const js = entry('.js', 'unbc-visitor')
  const html = entry('.html', js)
  const meta = JSON.parse(readFileSync(join(folder, 'metadata.json'), 'utf8')).fileMetadata[platform]
  const files: string[] = meta.assets.map(({ path }: { path: string }) => join(folder, path))
  const assets = new Map<string, string>()
  function verify(key: string, filename: string) {
    const source = readFileSync(filename)
    const file = files.find((path) => statSync(path).size === source.length && readFileSync(path).equals(source))
    if (!file) throw Error(platform + ' export is missing the current ' + filename)
    assets.set(key, readFileSync(file).toString('base64'))
  }
  const campus = 'src/pages/dev-indoor-maps/'
  verify('load', 'scripts/indoor-maps/visitor.zip')
  verify('loadGround', campus + 'campus-ground.bin')
  verify('loadSteps', campus + 'campus-stats.bin')
  for (const floor of 'B1234') verify('loadDetails' + floor, campus + 'floor-details-' + floor + '.bin')
  return { assets, www, html, js }
}

type Landing = { level: string; path: [number, number][] }
type Report = {
  type: string
  route?: unknown
  message?: string
  payload?: unknown
  trip?: { floors?: { steps: ((Landing & { arrival?: Landing }) | null)[] } }
}
type FloorHost = Window & { _domRefProxy: { camera(value: unknown): void; tap(point: [number, number]): void } }
type Action = { type: string; [key: string]: unknown }
type Props = {
  query?: string
  level?: string
  command?: { id: number; action: Action }
  mesh?: { enabled: boolean; dark: boolean; steps: boolean; following: number }
}

/** Replace only the native host. Expo, the map, directory, workers and drawings run from the export. */
async function field(page: Page, platform: string) {
  const { assets, www, html, js } = exported(platform)
  const events: Report[] = []
  const loads: string[] = []
  await page.exposeFunction('callField', (name: string, args: unknown[]) => {
    if (name === 'report') events.push(args[0] as Report)
    if (name === 'rendered' || name === 'hit') events.push({ type: name, payload: args[0] })
    if (!name.startsWith('load')) return
    const key = name + (args[0] ?? '')
    loads.push(key)
    if (!assets.has(key)) throw Error('Unexpected asset request ' + key)
    return assets.get(key)
  })
  await page.addInitScript((os) => {
    const host = window as typeof window & {
      callField(name: string, args: unknown[]): Promise<unknown>
    }
    const names = ['report', 'hit', 'rendered', 'load', 'loadDetails', 'loadGround', 'loadSteps']
    const props = {
      mesh: { enabled: false, real: false, dark: false, steps: false },
      plan: true,
      dark: false,
      query: 'Medical Clinic',
      level: '1',
      drawing: false,
      slopes: false,
    }
    function send(type: string, data: unknown) {
      window.dispatchEvent(new CustomEvent('$$dom_event', { detail: { type, data } }))
    }
    Object.assign(window, {
      setFieldProps(update: Props) {
        Object.assign(props, update)
        send('$$props', { names, props: { ...props } })
      },
      ReactNativeWebView: {
        injectedObjectJson: () => JSON.stringify({ EXPO_DOM_HOST_OS: os, initialProps: { names, props } }),
        async postMessage(text: string) {
          const { type, data } = JSON.parse(text)
          if (type !== '$$native_action') return
          const { uid, actionId, args } = data
          const result = await host.callField(actionId, args)
          send('$$native_action_result', { uid, actionId, result })
        },
      },
    })
  }, platform)

  const requests: string[] = []
  await page.route(/^https?:/, (route) => {
    const url = route.request().url()
    for (const name of [html, js])
      if (url === 'http://localhost/' + name) return route.fulfill({ path: join(www, name) })
    requests.push(url)
    return route.abort()
  })
  // Chromium may disallow file URLs. Fulfil the two entry files in memory on loopback.
  await page.goto(platform === 'ios' ? pathToFileURL(join(www, html)).href : 'http://localhost/' + html)
  let id = 0
  const send = (props: Props, action?: Action) =>
    page.evaluate(
      (update) => (window as typeof window & { setFieldProps(changes: Props): void }).setFieldProps(update),
      action ? { ...props, command: { id: ++id, action } } : props,
    )
  async function receive(type: string) {
    const next = () => events.findIndex((event) => event.type === type || event.type === 'failure')
    await expect.poll(next, { message: 'Waiting for Field ' + type, timeout: 30000 }).toBeGreaterThanOrEqual(0)
    const event = events.splice(next(), 1)[0]
    expect(event.type, event.message).toBe(type)
    return event
  }
  return { send, receive, requests, loads }
}

test('the exported Field map opens a clinic trip, previews a blocked lift and recognises shared links offline', async ({
  page,
  browserName,
}) => {
  const { send, receive, requests, loads } = await field(page, browserName === 'webkit' ? 'ios' : 'android')
  await receive('ready')
  expect(await receive('results')).toMatchObject({
    query: 'Medical Clinic',
    offices: expect.arrayContaining([
      expect.objectContaining({ name: 'Medical Clinic', place: expect.objectContaining({ name: '05-161' }) }),
    ]),
  })
  expect(await receive('native')).toMatchObject({ level: '1', floor: { level: '1' } })
  await send({ query: '04-313' })
  expect(await receive('results')).toMatchObject({
    mapOnly: '04-313 is a map location only. Directions unavailable.',
    places: [],
  })
  await send({}, { type: 'open', query: 'from=P01&to=05-161&profile=walk' })
  const clinic = await receive('opened')
  await send({}, { type: 'route', input: clinic.route })
  expect(await receive('route')).toMatchObject({
    trip: {
      distance: '303.0 m',
      service: { destination: 'Medical Clinic · 05-161' },
      alternative: { label: '202 m less outside', doors: ['06-201'] },
    },
  })
  await send({ level: '2' }, { type: 'open', query: 'from=10-2014&to=10-3012&instruction=3' })
  const lift = await receive('opened')
  expect(lift).toMatchObject({ index: 2 })
  expect(await receive('native')).toMatchObject({ level: '2', floor: { level: '2' } })
  await send({}, { type: 'route', input: lift.route })
  const planned = await receive('route')
  expect(planned).toMatchObject({
    trip: {
      distance: '46.6 m',
      guide: expect.arrayContaining([
        expect.objectContaining({ lift: 'Lift 10 West', transition: 'Floor 2 → Floor 3' }),
      ]),
    },
  })
  // Drive the same camera and hit callback as MapLibre Native. A correct list can still be
  // paired with a missing floor, an obscured label or a switch to the wrong landing.
  const step = planned.trip?.floors?.steps[2]
  expect(step).toMatchObject({ level: '2', arrival: { level: '3' } })
  const surfaces = page.locator('.floor-canvas')
  for (const { level, center, dark, go } of [
    { level: '2', center: step!.path.at(-1), dark: false, go: '3' },
    { level: '3', center: step!.arrival!.path[0], dark: true, go: '2' },
  ]) {
    expect(center).toHaveLength(2)
    await send({ level, mesh: { enabled: true, dark, steps: false, following: 2 } })
    await page.evaluate((center) => {
      const host = window as unknown as FloorHost
      host._domRefProxy.camera({
        center,
        anchor: [innerWidth / 2, innerHeight / 2],
        zoom: 20.5,
        pitch: 30,
        bearing: 0,
        pixelRatio: 1,
      })
    }, center)
    expect(await receive('rendered')).toMatchObject({ payload: level })
    await expect(surfaces.first()).toBeVisible()
    const point = await landingPoint(surfaces.last(), dark)
    await page.screenshot({ path: test.info().outputPath('lift-' + level + '.png') })
    await page.evaluate((point) => (window as unknown as FloorHost)._domRefProxy.tap(point), point)
    expect(await receive('hit')).toMatchObject({ payload: { go } })
  }
  // The phone still has a vector floor to display when detailed graphics are off.
  expect(await receive('native')).toMatchObject({ level: '3', floor: { level: '3' } })
  await send({ mesh: { enabled: false, dark: true, steps: false, following: 2 } })
  expect(await receive('rendered')).toMatchObject({ payload: null })
  await expect(surfaces.first()).toBeHidden()
  const enable = await blockRuleScripts(page)
  await send({}, { type: 'check', input: lift.route, slower: false, change: { lift: 'Lift 10 West' } })
  const rejected = await receive('checked')
  expect(rejected).toMatchObject({ error: expect.stringContaining('Cannot check indoor closures') })
  expect(rejected).not.toHaveProperty('preview')
  await enable()
  await send({}, { type: 'check', input: lift.route, slower: false, change: { lift: 'Lift 10 West' } })
  expect(await receive('checked')).toMatchObject({
    preview: {
      summary: expect.stringContaining('127.5 m'),
      input: { closed: [{ lift: 'Lift 10 West', local: true }] },
    },
  })
  await send({}, { type: 'open', query: 'view=study&studyFor=30&arriveIn=10' })
  await receive('openStudy')
  await send({}, { type: 'simulation', query: 'simulation=1' })
  expect(await receive('simulation')).toMatchObject({
    data: { people: expect.any(Number), devices: expect.any(Number) },
  })
  expect(loads.filter((name) => name === 'load')).toHaveLength(1)
  expect(requests).toEqual([])
  expect(await page.pageErrors()).toEqual([])
})
