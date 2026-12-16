import { write } from 'bun'
import { log } from 'node:console'
import { join } from 'node:path'
import assert from 'node:assert/strict'

// Diagnostic rendering of captured layer inputs. No MapLibre Native, tile data,
// label collision engine, basemap or Field app shell in these frames.
export async function render({ op, device, react, frames, center, places, stops, output }) {
  const load = (file) => import(join(op, 'packages', file))
  const { Svg, Path, Circle, Text, Rect } = await load('react-native/src/bridges/svg.ts')
  const { renderRoot } = await load('react-native/src/reconciler.ts')
  const { layoutReactNativeScene } = await load('react-native/src/rn-layout.ts')
  const { renderSceneWithSkia } = await load('core/src/skia-renderer.ts')
  const { width: w, height: h, scale } = device
  const create = react.createElement
  const views = [
    ['city', 'Prince George', 10.5, [-122.786, 53.921]],
    ['north', 'Hart', 12, [-122.798, 53.978]],
    ['south', 'College Heights', 12, [-122.808, 53.865]],
    ['unfiltered', 'Downtown', 13.75, center],
    ['filtered', 'Downtown', 13.75, center],
    ['local', 'Downtown', 14, center],
    ['bays', 'Downtown', 15, center],
  ]
  for (const [file, title, z, [lon, lat]] of views) {
    const frame = frames.get(z)
    const k = 512 * 2 ** z
    const my = (a) => Math.asinh(Math.tan((a * Math.PI) / 180)) / (2 * Math.PI)
    const project = ([x, y]) => [w / 2 + ((x - lon) * k) / 360, h / 2 + (my(lat) - my(y)) * k]
    const elements = []
    const add = (t, p, c) => elements.push(create(t, { ...p, key: elements.length }, c))
    const box = (x, y, width, height, fill) => add(Rect, { x, y, width, height, fill })
    const label = (text, x, y, fontSize, fill = '#152135', weight = '600', anchor = 'start') =>
      add(Text, { x, y, fontSize, fontWeight: weight, fill, textAnchor: anchor }, text)
    const bg = '#f2f5f7'
    box(0, 0, w, h, bg)
    const lines = frame.lines.flatMap((f) => {
      const coords = f.geometry.coordinates.map(project)
      if (
        coords.every(([x]) => x < -20) ||
        coords.every(([x]) => x > w + 20) ||
        coords.every(([, y]) => y < 0) ||
        coords.every(([, y]) => y > h)
      )
        return []
      return [
        {
          d: 'M' + coords.map((xy) => xy.map((n) => n.toFixed(3)).join(' ')).join(' L'),
          color: f.properties.color,
        },
      ]
    })
    for (const casing of [true, false])
      for (const line of lines)
        add(Path, {
          d: line.d,
          fill: 'none',
          stroke: casing ? '#ffffff' : line.color,
          strokeWidth: frame.width + (casing ? 1.9 : 0),
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        })
    // The baseline uses the same street-stop data as the old mobile layer.
    // The other frames draw the real layer outputs without further filtering.
    const points = file === 'unfiltered' ? stops.filter((f) => !places[f.properties.row].facts.exchange) : frame.stops
    const drawn = points.filter((f) => {
      const [x, y] = project(f.geometry.coordinates)
      return x >= 0 && x <= w && y >= 73 && y <= h - 48
    })
    log(file, 'visible stops', drawn.length)
    for (const f of [...frame.hubs, ...drawn]) {
      const [cx, cy] = project(f.geometry.coordinates)
      if (cx < -12 || cx > w + 12 || cy < -12 || cy > h + 12) continue
      const letter = f.properties.letter
      add(Circle, {
        cx,
        cy,
        r: letter ? 10 : frame.stopRadius + 0.5,
        fill: letter ? '#ffffff' : f.properties.color,
        stroke: letter ? '#162030' : '#ffffff',
        strokeWidth: letter ? 2 : 1,
      })
      if (letter) label(letter, cx, cy + 4, 12, '#162030', '700', 'middle')
    }
    box(0, 0, w, 73, '#ffffff')
    label(file === 'unfiltered' ? 'BASELINE   /   ALL STOPS' : 'PGMAPS   /   TRANSIT', 18, 24, 10, '#075e69', '700')
    label(title, 18, 52, 21)
    label('Zoom ' + z, w - 18, 51, 13, '#41546b', '500', 'end')
    box(0, h - 48, w, 48, '#ffffff')
    label('OpenPeach', 18, h - 19, 12, '#162030', '700')
    label('Layer simulation  /  iPhone 17 Pro', w - 18, h - 19, 12, '#41546b', '500', 'end')
    const svg = create(Svg, { width: w, height: h, viewBox: '0 0 ' + w + ' ' + h }, elements)
    const root = renderRoot(svg)
    const scene = root.getSceneTree()
    assert.ok(scene.props.vectorDrawList.ops.length >= lines.length * 2)
    const layout = layoutReactNativeScene(scene, { width: w, height: h, statusBarStyle: 'none' })
    const { png, width, height, rgba } = await renderSceneWithSkia(layout, {
      width: w,
      height: h,
      scale,
      backgroundColor: bg,
    })
    assert.equal(width, device.physicalWidth)
    assert.equal(height, device.physicalHeight)
    let ink = 0
    for (let i = 80 * scale * width * 4; i < (height - 50 * scale) * width * 4; i += 4)
      if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) > 65) ink++
    assert.ok(ink > 1000)
    await write(join(output, file + '.png'), png)
    log('Skia', file, width, height, ink, 'colored pixels')
    root.unmount()
  }
}
