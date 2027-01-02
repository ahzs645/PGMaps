import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import type { MapRef } from '@/components/ui/map'
import { downloadBlob } from '@/lib/download'
import { captureMapImage } from '@/lib/mapImageCapture'
import { downloadStudioImage } from './exportImage'
import type { StudioProject } from './project'
import { presetProfile } from './street/profile'
import { createStudy } from './study'
import { CITY_TREES_LAYER } from './style'

vi.mock('@/lib/download', () => ({ downloadBlob: vi.fn() }))
vi.mock('@/lib/mapImageCapture', () => ({ captureMapImage: vi.fn() }))

const site = siteRectangle([-122.75, 53.91], 120, 90)
const roof = {
  id: '1',
  source: 'PG Maps LiDAR · roof candidate',
  name: 'Roof',
  geometry: siteRectangle([-122.75, 53.91], 12, 6),
  heightM: 9,
  floors: null,
  use: null,
}
const project: StudioProject = {
  format: 'urban-studio-v1',
  name: 'Central precinct',
  colorMode: 'height',
  street: presetProfile(),
  scenario: {
    site,
    corridor: null,
    floorHeightM: 3,
    baseline: [roof],
    proposed: [roof, { ...roof, id: '2', heightM: 15 }, { ...roof, id: '3', heightM: null }],
  },
}
const study = createStudy(project.scenario)

function fixture({ width = 900, pitch = 0, visible = true, encode = true, trees = false } = {}) {
  const source = { width: 2 * width, height: 800 } as HTMLCanvasElement
  const png = new Blob(['image'], { type: 'image/png' })
  const attribution = '© Local provider · ' + 'Site'.repeat(25)
  vi.mocked(captureMapImage).mockResolvedValue({
    canvas: source,
    cssWidth: width,
    cssHeight: 400,
    metersPerCssPixel: 2,
    attribution,
    bearing: -30,
    northAngle: Math.PI / 6,
    pitch,
  })
  const map = {
    getCenter: () => ({ lng: -122.75, lat: 53.91 }),
    getLayer: (id: string) => (trees && id === CITY_TREES_LAYER ? { id } : undefined),
    queryRenderedFeatures: () => (visible ? [{ layer: { type: pitch ? 'fill-extrusion' : 'fill' } }] : []),
  } as unknown as MapRef
  const ctx = {
    fillText: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    beginPath: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 7 }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (resolve: BlobCallback) => resolve(encode ? png : null),
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  return { map, canvas, source, ctx, png, text: () => ctx.fillText.mock.calls.map(([line]) => line).join(' ') }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Urban studio map PNG', () => {
  it('preserves the captured pixels, orientation, scale, attribution and numeric building bins', async () => {
    const f = fixture({ pitch: 54 })
    await downloadStudioImage(f.map, project, study, false, 'scan')
    expect(captureMapImage).toHaveBeenCalledWith(f.map)
    expect(f.canvas.width).toBe(f.source.width)
    expect(f.canvas.height).toBeGreaterThan(f.source.height)
    expect(f.ctx.drawImage).toHaveBeenCalledWith(f.source, 0, 0)
    expect(f.ctx.scale).toHaveBeenCalledWith(2, 2)
    expect(f.ctx.rotate).toHaveBeenCalledWith(Math.PI / 6)
    expect(f.text()).toContain('100 m at centre')
    expect(f.text()).toContain('Central precinct Urban scan · Proposed · 1.1 ha')
    expect(f.text()).toMatch(/Height \(m\).*9 ≤ x < .*≤ 15 Unknown/)
    expect(f.text()).toContain('LiDAR roof candidates')
    expect(f.text()).toContain('© Local provider')
    expect(downloadBlob).toHaveBeenCalledWith(f.png, 'urban-scan-proposed.png')
  })

  it('wraps long titles and credits on phones and follows the existing scenario', async () => {
    const f = fixture({ width: 320 })
    const name = 'A'.repeat(80)
    await downloadStudioImage(f.map, { ...project, name, colorMode: 'change' }, study, true, 'plan')
    expect(f.text()).toContain('Site plan · Existing')
    expect(f.text()).toContain('Unchanged Added Removed Edited')
    const compact = f.text().replace(/ /g, '')
    expect(compact).toContain(name)
    expect(compact).toContain('Site'.repeat(25))
    for (const [text, x, y, maxWidth] of f.ctx.fillText.mock.calls) {
      if (maxWidth === undefined) continue
      expect(x + f.ctx.measureText(text).width).toBeLessThanOrEqual(320 - 16)
      expect(y * 2).toBeLessThan(f.canvas.height - f.source.height)
    }
    expect(downloadBlob).toHaveBeenCalledWith(f.png, 'urban-plan-existing.png')
  })

  it('omits the key when buildings are hidden, and omits scale for steep pitches', async () => {
    const f = fixture({ visible: false, pitch: 65 })
    await downloadStudioImage(f.map, project, study, false, 'plan')
    expect(f.text()).not.toMatch(/Buildings|at centre/)
    expect(f.text()).toContain('Pitch 65°')
  })

  it('says that standing City trees are illustrative, only while they are drawn', async () => {
    const shown = fixture({ pitch: 54, trees: true })
    await downloadStudioImage(shown.map, project, study, false, 'plan')
    expect(shown.text()).toContain('City trees are illustrative.')
    const flat = fixture()
    await downloadStudioImage(flat.map, project, study, false, 'plan')
    expect(flat.text()).not.toContain('illustrative')
  })

  it('distinguishes civic inventory dates from construction dates and preserves unknown heights', async () => {
    const f = fixture()
    const civic = { ...roof, source: 'City of Prince George · civic facility', heightM: null, year: 2004 }
    const scenario = { ...project.scenario, baseline: [civic], proposed: [civic] }
    await downloadStudioImage(f.map, { ...project, scenario }, createStudy(scenario), true, 'scan')
    expect(f.text()).toContain('Year is the installation date.')
    expect(f.text()).toContain('Unknown')
    expect(f.text()).not.toContain('m per floor')
  })

  it('displays yearly colour breaks without thousands separators', async () => {
    const f = fixture()
    const baseline = [
      { ...roof, year: 1958 },
      { ...roof, id: '2', year: 2004 },
    ]
    const scenario = { ...project.scenario, baseline, proposed: baseline }
    await downloadStudioImage(f.map, { ...project, scenario, colorMode: 'year' }, createStudy(scenario), true, 'scan')
    expect(f.text()).toMatch(/1958 ≤ x < .*≤ 2004/)
    expect(f.text()).not.toContain('1,958')
  })

  it('keeps the landform caveat separate from the building palette', async () => {
    const f = fixture()
    await downloadStudioImage(f.map, project, study, true, 'landform')
    expect(f.text()).toContain('Terrain may be synthetic')
    expect(f.text()).not.toContain('Height (m)')
  })

  it('uses the active terrain source and method when available', async () => {
    const f = fixture()
    const note = 'UNBC plot medians · Elevation 500–640 m · 50 m grid'
    await downloadStudioImage(f.map, project, study, true, 'landform', note)
    expect(f.text()).toContain(note)
    expect(f.text()).not.toContain('Terrain may be synthetic')
  })

  it('stops before composing a stale legend if the project changes during capture', async () => {
    const f = fixture()
    const assertCurrent = () => {
      throw Error('Project changed')
    }
    await expect(downloadStudioImage(f.map, project, study, false, 'plan', undefined, assertCurrent)).rejects.toThrow(
      'Project changed',
    )
    expect(captureMapImage).toHaveBeenCalledWith(f.map)
    expect(f.ctx.drawImage).not.toHaveBeenCalled()
    expect(downloadBlob).not.toHaveBeenCalled()
  })

  it('checks the project again if it changes during PNG encoding', async () => {
    const f = fixture()
    let current = true
    f.canvas.toBlob = (resolve) => {
      current = false
      resolve(f.png)
    }
    const assertCurrent = () => {
      if (!current) throw Error('Project changed')
    }
    await expect(downloadStudioImage(f.map, project, study, false, 'plan', undefined, assertCurrent)).rejects.toThrow(
      'Project changed',
    )
    expect(f.ctx.drawImage).toHaveBeenCalled()
    expect(downloadBlob).not.toHaveBeenCalled()
  })

  it('does not download a blank file if capture or PNG encoding fails', async () => {
    const f = fixture({ encode: false })
    vi.mocked(captureMapImage).mockRejectedValueOnce(new Error('Provider blocked'))
    await expect(downloadStudioImage(f.map, project, study, true, 'plan')).rejects.toThrow('Provider blocked')
    await expect(downloadStudioImage(f.map, project, study, true, 'plan')).rejects.toThrow('encode a PNG')
    expect(downloadBlob).not.toHaveBeenCalled()
  })
})
