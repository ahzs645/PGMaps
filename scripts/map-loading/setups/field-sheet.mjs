// Browser proxy for a registered offline map. Only synthetic marks, no private sheets.
export async function setup({ page }) {
  await page.evaluate(
    async ({ baseline, tiled }) => {
      const m = window.__m
      m.jumpTo({ center: [-122.75, 53.914], zoom: 12 })
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 768
      const c = canvas.getContext('2d')
      c.fillStyle = '#c2e7cf'
      c.fillRect(0, 0, 768, 768)
      c.strokeStyle = '#1b6850'
      c.lineWidth = 3
      for (let x = 0; x < 768; x += 64) {
        c.strokeRect(x, 0, 64, 768)
        c.strokeRect(0, x, 768, 64)
      }
      c.strokeStyle = '#0965ac'
      c.lineWidth = 10
      c.beginPath()
      c.moveTo(50, 65)
      c.lineTo(720, 670)
      c.stroke()
      const corners = [
        [-123, 54.1],
        [-122.5, 54.1],
        [-122.5, 53.73],
        [-123, 53.73],
      ]
      const url = canvas.toDataURL()
      const detail = tiled
        ? [0, 1, 2, 3].map((i) => {
            const tile = document.createElement('canvas')
            tile.width = tile.height = 768
            tile.getContext('2d').drawImage(canvas, 384 * (i % 2), 384 * Math.floor(i / 2), 384, 384, 0, 0, 768, 768)
            return tile.toDataURL()
          })
        : undefined
      const style = baseline
        ? {
            sources: { sheet: { type: 'image', url, coordinates: corners } },
            layers: [{ id: 'field-sheet', source: 'sheet', type: 'raster' }],
          }
        : (await import('/src/lib/fieldNotes/sheetTiles.ts')).sheetStyle(url, corners, detail)
      for (const [name, source] of Object.entries(style.sources)) m.addSource(name, source)
      for (const layer of style.layers) if (layer.id.startsWith('field-sheet')) m.addLayer(layer)
    },
    { baseline: process.env.PGMAPS_SHEET_BASELINE === '1', tiled: process.env.PGMAPS_SHEET_TILED === '1' },
  )
}
