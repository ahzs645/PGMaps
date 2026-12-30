import { unzipSync, strFromU8 } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkedGrid } from './catalogue'
import { makePlate, releasePlate } from './model'
import { creditsText, exportPlate, filename, modelPackage } from './export'

/** Small, untextured geometry exercises the real Three exporters without WebGL or a full mine load. */
function sample(id: 'fording' | 'milligan' | 'highland') {
  const grid = checkedGrid(id, {
    site: id,
    epsg: id === 'fording' ? 2955 : 3157,
    west: 500000,
    north: 5600000,
    centre: [-123, 50],
    rows: 2,
    columns: 2,
    step: id === 'highland' ? 30 : 12,
    survey: id === 'highland' ? null : id === 'fording' ? 2016 : 2025,
    tiles: ['test-surface.tif'],
    supported: 4,
    total: 4,
    dm: [104, 110, 100, 106],
  })
  return makePlate({ id, kind: 'mine', grid }, 1.5)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Portable tabletop model credits', () => {
  it('places a notice in the GLB header metadata and preserves the source details without changing the viewer', async () => {
    // GLTFExporter uses the browser FileReader even for a mesh with no images.
    vi.stubGlobal(
      'FileReader',
      class {
        result: ArrayBuffer | null = null
        onloadend?: () => void
        async readAsArrayBuffer(blob: Blob) {
          this.result = await blob.arrayBuffer()
          this.onloadend?.()
        }
      },
    )
    const plate = sample('fording')
    try {
      const bytes = await (await exportPlate(plate, 'glb')).arrayBuffer()
      const chunk = new DataView(bytes).getUint32(12, true)
      const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, chunk)))
      expect(gltf.asset.copyright).toContain('Open Government Licence – British Columbia')
      const extras = gltf.nodes.find((node: { name: string }) => node.name === plate.root.name).extras
      expect(extras).toMatchObject({
        credit: gltf.asset.copyright,
        surveyYear: null,
        sheetYear: 2016,
        verticalMultiplier: 1.5,
      })
      expect(extras.licences[0]).toContain('open-government-licence-bc')
      expect(extras.sources[0]).toContain('lidar.gov.bc.ca')
      expect(extras.notes.join(' ')).toContain('flight date is unconfirmed')
      expect(plate.root.userData).not.toHaveProperty('licences')
    } finally {
      releasePlate(plate)
    }
  })
  it('keeps the USDZ anchoring intact inside a ZIP with matching UTF-8 credits', async () => {
    const plate = sample('milligan')
    try {
      const file = filename(plate, 'usdz')
      const archive = unzipSync(new Uint8Array(await (await modelPackage(plate, 'usdz')).arrayBuffer()))
      expect(Object.keys(archive).sort()).toEqual([file, file + '.credits.txt'])
      const credits = strFromU8(archive[file + '.credits.txt'])
      expect(credits).toBe(creditsText(plate, 'usdz'))
      expect(credits).toContain(file)
      expect(credits).toContain('Height ×1.5')
      expect(credits).toContain('LidarBC terrain from 2025.')
      expect(credits).toContain('test-surface.tif')
      expect(credits).not.toContain('2021')
      const model = strFromU8(unzipSync(archive[file])['model.usda'])
      expect(model).toContain('metersPerUnit = 1')
      expect(model).toContain('preliminary:planeAnchoring:alignment = "horizontal"')
    } finally {
      releasePlate(plate)
    }
  })
  it('keeps federal mosaic and Copernicus attribution separate from LidarBC', () => {
    const plate = sample('highland')
    try {
      const text = creditsText(plate, 'glb')
      expect(text).toContain('Open Government Licence – Canada')
      expect(text).toContain('Copernicus DEM GLO-30')
      expect(text).toContain('mixed survey dates')
      expect(text).toContain('open-government-licence-canada')
      expect(text).not.toContain('LidarBC')
    } finally {
      releasePlate(plate)
    }
  })
})
