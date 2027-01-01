import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import init, * as api from '../../../../crates/lidar-occlusion/pkg/lidar.js'
import { run } from '../../../../crates/lidar-occlusion/web/analyze.mjs'
import { exportParts } from '../../../../crates/lidar-occlusion/web/export.mjs'
import { classes, importedPlot, maxPoints, sliceCell, trackRms } from './plot'

it('runs the shipped WASM and preserves the voxel order, classes and track in downloads', async () => {
  await init({ module_or_path: new Uint8Array(readFileSync('crates/lidar-occlusion/pkg/lidar_bg.wasm')) })
  const plot = run(api, null, 0.5, 0.05)
  expect(plot.track.length / 8).toBe(64)
  expect(plot.beams.length / 10).toBe(23040)
  expect(trackRms(plot.track)).toBeLessThan(0.001)
  expect(plot.counts).toEqual([58820, 4272, 169585, 13083])
  const [nx, ny, nz] = plot.shape
  expect(sliceCell(plot, false, 1, 2, 0)).toBe(2 + nx * (1 + ny * (nz - 1)))
  expect(sliceCell(plot, true, 2, 1, 0)).toBe(1 + nx * (ny - 1 + ny * 2))
  const grid = JSON.parse(exportParts(plot, 'voxels').join(''))
  expect(grid.classes).toEqual(classes.map((c) => c.label))
  expect(Uint8Array.from(grid.cells).every((value, i) => value === plot.cells[i])).toBe(true)
  expect(grid.cells).toHaveLength(nx * ny * nz)
  expect(exportParts(plot, 'track').join('').trim().split('\n')).toHaveLength(65)
  expect(exportParts(plot, 'beams').join('').trim().split('\n')).toHaveLength(23041)
})

it('offers only bounded local plots with unsampled returns from Import & data', () => {
  const file = new File([], 'sample.las')
  const point = { kind: 'file' as const, id: 'one', name: file.name, file }
  expect(importedPlot(point)).toBe(file)
  expect(importedPlot({ ...point, thinned: true })).toBeNull()
  expect(importedPlot({ ...point, kind: 'copc' })).toBeNull()
  expect(importedPlot({ ...point, pointCount: maxPoints + 1 })).toBeNull()
  expect(importedPlot(null)).toBeNull()
})
