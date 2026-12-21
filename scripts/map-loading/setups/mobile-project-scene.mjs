// Browser companion to the native scene renderer. Use Explorer at 390 x 844.
export async function setup({ page }) {
  await page.evaluate(async (baseline) => {
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const json = async (path) => (await fetch(withBase(path))).json()
    const story = await json('/data/projects/where-is-north-bc.json')
    const def = story.workspace.layers.find((l) => l.id === 'health-authorities')
    const map = window.__m
    map.jumpTo({ center: [-122.75, 53.91], zoom: 5 })
    map.addSource('project-test', { type: 'geojson', data: await json(def.data) })
    const { sceneLayers } = baseline ? {} : await import('/src/lib/mapApps/projectScene.ts')
    window.selectChapter = (i) => {
      const paint = baseline
        ? { fillColor: def.fillColor, fillOpacity: def.fillOpacity }
        : sceneLayers(story, story.scenes[i], [def.id])[0]
      if (!map.getLayer('project-fill'))
        map.addLayer({
          id: 'project-fill',
          type: 'fill',
          source: 'project-test',
          paint: { 'fill-color': paint.fillColor, 'fill-opacity': paint.fillOpacity },
        })
      else {
        map.setPaintProperty('project-fill', 'fill-color', paint.fillColor)
        map.setPaintProperty('project-fill', 'fill-opacity', paint.fillOpacity)
      }
    }
    window.selectChapter(0)
  }, process.env.PGMAPS_SCENE_BASELINE === '1')
}
export const actions = [
  {
    name: 'chapter-change',
    holdMs: 1200,
    async run({ page }) {
      await page.evaluate(() =>
        [1, 0, 1, 0, 1].forEach((scene, i) => setTimeout(() => window.selectChapter(scene), i * 110)),
      )
    },
  },
]
