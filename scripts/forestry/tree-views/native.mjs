/* global Buffer, console, window, document */
import { expect } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// Read the map's own backing store in the same task as redraw. Waiting
// even one animation frame can leave a WebGL canvas empty.
export async function nativeDrive(page, start, path) {
  const poses = []
  for (const distance of [start, start + 1000]) {
    if (distance !== start) expect(await page.evaluate((m) => window.treeMap.seek(m), distance)).toBe(true)
    await page.waitForFunction(
      ({ distance, previous }) => {
        const map = window.treeMap.findMap()
        const layer = map?.getLayer('forestry-trees')?.implementation
        const anchor = layer?.settledAnchor
        // The controller aims 40 m ahead and the forest anchor moves after
        // 75 m. The two stations are a kilometre apart on both routes.
        return (
          map?.getTerrain() &&
          layer?.bakedCards &&
          layer.treeCount > 0 &&
          anchor &&
          map.getCenter().distanceTo(anchor) < 120 &&
          (!previous || map.getCenter().distanceTo(previous) > 500) &&
          !window.treeMap.preparing() &&
          Number(
            document.querySelector('[data-testid="visuals-road-view"] input[aria-label="Route position"]')?.value,
          ) === distance
        )
      },
      { distance, previous: poses.at(-1)?.anchor },
      { timeout: 600000, polling: 500 },
    )
    const { png, ...pose } = await page.evaluate(() => {
      const { findMap, grab, timeFrames, median } = window.treeMap
      const map = findMap()
      const id = 'forestry-trees'
      const layer = map.getLayer(id).implementation
      if (layer.error) throw new Error(layer.error)
      const image = grab(map)
      const times = timeFrames(map, 9)
      let bare
      map.setLayoutProperty(id, 'visibility', 'none')
      try {
        bare = grab(map)
      } finally {
        map.setLayoutProperty(id, 'visibility', 'visible')
        map.redraw()
      }
      let changed = 0
      for (let i = 0; i < image.data.length; i += 4) {
        let delta = 0
        for (let c = i; c < i + 3; c++) delta += Math.abs(image.data[c] - bare.data[c])
        if (delta > 12) changed++
      }
      return {
        png: image.c.toDataURL(),
        trees: layer.treeCount,
        anchor: layer.settledAnchor,
        cover: (changed * 4) / image.data.length,
        frameMs: median(times),
        times,
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      }
    })
    await writeFile(
      path + '-' + (distance === start ? 'start' : 'settled') + '.png',
      Buffer.from(png.split(',')[1], 'base64'),
    )
    console.log(distance, pose)
    expect(pose.anchor).toBeTruthy()
    expect(pose.pitch, 'expected the camera to face the stand').toBeGreaterThan(70)
    expect(pose.cover).toBeGreaterThan(0.01)
    expect(pose.frameMs).toBeGreaterThan(0)
    poses.push({ distance, ...pose })
  }
  return poses
}
