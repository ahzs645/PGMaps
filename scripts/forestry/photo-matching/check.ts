/**
 * Stage 3: check the pose against the near ground. Writes the model's view (imagery on terrain) beside the photo,
 * and the photo with visible mapped features drawn by the same camera, fading with range.
 * Lines given as `controls.lines` are measured: each photo point's distance to the nearest projected mapped line.
 *
 *   node --import tsx scripts/forestry/photo-matching/check.ts <case.json> [--pose name] [--no-render] [--layers]
 */
import { buildHitBuffer } from '../../../src/pages/dev-forestry/photoHitBuffer'
import { visiblePhotoMask } from './lib/photoMask'
import { writeFileSync } from 'node:fs'
import { readPhotoSheet, type PhotoLineLayer } from '../../../src/lib/fieldNotes/photoSheet'
import { join } from 'node:path'
import { createCanvas, drawLines, imageryFor, layer, poseFrom, project, render, rings, saveJpeg, terrainFor, wedge, type LngLat, type Pose, type Source } from './lib/geo'
import { fmt, readCase, workFrame, writeCase, type PoseRecord } from './lib/photo'

const args = process.argv.slice(2)
const c = readCase(args[0])
const poseName = args.includes('--pose') ? args[args.indexOf('--pose') + 1] : null
const rec: PoseRecord | undefined = poseName ? (c.results?.poses as Record<string, PoseRecord> | undefined)?.[poseName] : c.pose
if (!rec) throw Error('No pose: run orient.ts (or name a stored pose with --pose).')
const frame = await workFrame(c.photo, c.metadata)
const pose = poseFrom({ ...rec, width: frame.width, height: frame.height })
const src = await terrainFor(rec.lng, rec.lat, rec.bearing)
const tag = poseName ?? 'pose'

// Mapped features, out to 12 km along the view.
const box = wedge(rec.lng, rec.lat, rec.bearing, 12000, 32)
const year = new Date().getFullYear()
const raw = {
  streams: await layer('streams', box, ' AND STREAM_ORDER>=2'),
  water: [...(await layer('lakes', box)), ...(await layer('rivers', box))],
  wetlands: await layer('wetlands', box),
  ftenRoads: await layer('ftenRoads', box),
  draRoads: await layer('draRoads', box),
  blocks: (await layer('cutblocks', box)).filter((f) => (f.properties?.HARVEST_START_YEAR_CALENDAR ?? 0) >= year - 30),
}
const recent = raw.blocks.filter((f) => (f.properties?.HARVEST_START_YEAR_CALENDAR ?? 0) >= year - 3)
const older = raw.blocks.filter((f) => (f.properties?.HARVEST_START_YEAR_CALENDAR ?? 0) < year - 3)

const shown = await workFrame(c.photo, c.metadata)
const ctx = shown.canvas.getContext('2d')
const lift = ctx.getImageData(0, 0, shown.width, shown.height)
for (let i = 0; i < lift.data.length; i++) if (i % 4 !== 3) lift.data[i] = 255 * Math.pow(lift.data[i] / 255, 1 / 1.5)
ctx.putImageData(lift, 0, 0)
const layers: PhotoLineLayer[] = []
const hits = args.includes('--layers') ? buildHitBuffer(pose, src, { width: Math.min(1050, pose.width) }) : null
function draw(features: GeoJSON.Feature[], label: string, color: string, width: number) {
  const runs: PhotoLineLayer['runs'] = []
  const owners: number[] = []
  if (hits) {
    // Each outline can break into many visible pieces. Keep them tied to the same fill and style.
    for (const [id, feature] of features.entries()) {
      drawLines(ctx, pose, src, rings([feature]), color, 1, width, runs)
      while (owners.length < runs.length) owners.push(id)
    }
  } else drawLines(ctx, pose, src, rings(features), color, 1, width)
  layers.push({ label, color, width, runs, owners, mask: hits ? visiblePhotoMask(hits, features) : undefined })
}
draw(raw.wetlands, 'Wetlands', '#a0ff60', 1)
draw(older, 'Older cutblocks', '#c060ff', 1.5)
draw(recent, `Cutblocks ${year - 3}+`, '#ff40ff', 2.5)
draw(raw.water, 'Lakes and rivers', '#3080ff', 2)
draw(raw.streams, 'Streams', '#00e5ff', 1.5)
draw(raw.draRoads, 'Road atlas', '#ffffff', 1.5)
draw(raw.ftenRoads, 'FTEN roads', '#ffe000', 2)
if (args.includes('--layers')) {
  // The canvas re-encodes the image without the camera's location or original EXIF.
  const sheet = readPhotoSheet({
    format: 'pgmaps-photo-layers', version: 1, width: frame.width, height: frame.height,
    image: frame.canvas.toDataURL('image/jpeg', 0.92),
    layers: layers.filter((l) => l.runs.length || l.mask),
  })
  writeFileSync(join(c.out!, `photo-layers-${tag}.json`), JSON.stringify(sheet, (_, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v))
}
ctx.font = '15px sans-serif'
layers.forEach(({color, label}, i) => {
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  ctx.fillRect(6, 6 + i * 20, 150, 19)
  ctx.fillStyle = color
  ctx.fillText(label, 12, 21 + i * 20)
})
saveJpeg(shown.canvas, join(c.out!, `check-features-${tag}.jpg`))

// Measured lines.
const lineSets: Record<string, LngLat[][]> = { streams: rings(raw.streams), ftenRoads: rings(raw.ftenRoads), draRoads: rings(raw.draRoads), lakes: rings(raw.water), wetlands: rings(raw.wetlands), cutblocks: rings(raw.blocks) }
function lineDistance(p: Pose, s: Source, lines: LngLat[][], u: number, v: number, radius = 150) {
  let best = Infinity
  for (const l of lines) {
    let prev: { x: number; y: number } | null = null
    for (let i = 0; i < l.length; i++) {
      const [x, y] = l[i]
      const q = project(p, x, y, s.elevationAt(x, y))
      if (q && prev && Math.abs(q.x - u) < radius && Math.abs(q.y - v) < radius) {
        const dx = q.x - prev.x, dy = q.y - prev.y, L = dx * dx + dy * dy
        const t = L ? Math.max(0, Math.min(1, ((u - prev.x) * dx + (v - prev.y) * dy) / L)) : 0
        best = Math.min(best, Math.hypot(prev.x + t * dx - u, prev.y + t * dy - v))
      }
      prev = q
    }
  }
  return best
}
const measured: Record<string, { rmsPx: number; points: number; missing: number }> = {}
for (const line of c.controls?.lines ?? []) {
  const d = line.pixels.map(([u, v]) => lineDistance(pose, src, lineSets[line.layer], u, v))
  const ok = d.filter(Number.isFinite)
  measured[line.name] = { rmsPx: Math.sqrt(ok.reduce((s, v) => s + v * v, 0) / Math.max(1, ok.length)), points: ok.length, missing: d.length - ok.length }
}
c.results = { ...c.results, [`check:${tag}`]: { lines: measured } }
writeCase(c)

if (!args.includes('--no-render')) {
  const images = await imageryFor(rec.lng, rec.lat, rec.bearing)
  const scale = 0.5
  const model = render(pose, src, images, scale)
  const side = createCanvas(frame.width * scale * 2 + 10, frame.height * scale), sctx = side.getContext('2d')
  sctx.fillStyle = '#fff'
  sctx.fillRect(0, 0, side.width, side.height)
  sctx.drawImage(frame.canvas, 0, 0, frame.width * scale, frame.height * scale)
  sctx.drawImage(model, frame.width * scale + 10, 0)
  sctx.font = '15px sans-serif'
  sctx.fillStyle = '#ff0'
  sctx.fillText('photo', 8, 20)
  sctx.fillText(`model: ${fmt(rec.bearing, 1)}° / ${fmt(rec.pitch, 1)}° / roll ${fmt(rec.roll, 1)}°, eye ${fmt(rec.alt, 0)} m`, frame.width * scale + 18, 20)
  saveJpeg(side, join(c.out!, `check-model-${tag}.jpg`))
}
for (const [name, m] of Object.entries(measured)) console.log(`${name.padEnd(20)} ${fmt(m.rmsPx)} px RMS over ${m.points} points${m.missing ? `, ${m.missing} with no mapped line within 150 px` : ''}`)
console.log(`wrote ${join(c.out!, `check-features-${tag}.jpg`)}${args.includes('--no-render') ? ' (model view skipped: --no-render)' : ` and check-model-${tag}.jpg`}`)
