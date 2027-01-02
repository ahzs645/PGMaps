import { describe, expect, it } from 'vitest'
import { hydrateSourceVoxels } from '../../columns/sourceGrid'
import { plotSessions } from '../../panelSession'
import type { Cloud } from '../../cloud'
import { readView, viewHash } from '../../viewState'
import { MAX_CODE, shareView, validateViewCode } from './shareView'

const core: Cloud = {
  id: '1-19',
  label: 'Example core',
  crs: 26910,
  origin: [0, 0],
  size: 50,
  source: 'fixture',
  sourceCount: 2,
  positions: Float32Array.of(0, 0, 0, 1, 2, 4),
  ids: Uint32Array.of(8, 40),
  heightRange: [0, 4],
  models: [{ id: 'test', label: 'Sample', instance: Int32Array.of(9, 11) }],
}
const base = 'https://pg.example/dev/lidar/explorer/'
const sample =
  '#view=points&fit=1&return=40&segment=11&h=1,4&az=95&el=-23&zoom=3.25&dx=10&dy=-20&axis=y&width=1&center=2'
function code(cloud: Cloud) {
  const { state, camera, picked } = readView(cloud, sample)
  return viewHash(cloud, state, camera, picked)
}

describe('LiDAR share codes', () => {
  it('preserves fit, section, camera, filter, model segment and original return ID', () => {
    const expected = code(core) + '&panel=section'
    const result = shareView(core, code(core), () => base + '?session=discard#panel=section', true)
    expect(result).toMatchObject({ hash: expected, url: base + expected })
    if ('error' in result) throw Error(result.error)
    expect(result.embed).toContain('src="' + base + expected.replace(/&/g, '&amp;') + '"')
    expect(result.embed).not.toContain('session=')
    expect(validateViewCode(core, expected + '\n')).toEqual({ hash: expected })
    const view = readView(core, expected)
    expect(view.picked).toBe(1)
    expect(view.camera).toEqual({ azimuth: 95, elevation: -23, zoom: 3.25, panX: 10, panY: -20 })
    expect(view.state).toMatchObject({ fit: true, filters: { segment: 11, height: [1, 4], section: { axis: 'y' } } })
  })

  it('only emits a code for survey attachments and local files even with embedding enabled', () => {
    for (const id of ['3792', '3793', 'nazko', 'local']) {
      const cloud = { ...core, id, label: '/private/user-file.laz', source: 'sensitive' }
      const result = shareView(cloud, code(cloud), () => base + '?credential=secret', true)
      expect(result).toEqual({ hash: code(cloud), url: null, embed: null })
      expect(JSON.stringify(result)).not.toMatch(/secret|sensitive|private|https:|\.laz/)
    }
    for (const page of ['file:///private/PGMaps.html', 'blob:example', 'invalid']) {
      expect(shareView(core, code(core), () => page, true)).toEqual({ hash: code(core), url: null, embed: null })
    }
    expect(shareView(core, code(core), () => base, false)).toEqual({ hash: code(core), url: null, embed: null })
  })

  it('retains native raster settings, rejects private identifiers and scopes sessions by view', () => {
    const suffix = '&panel=rasters&rsActive=height&rsMode=flat&rsGap=7&rsGain=1.5&rsMissing=1'
    const raw = code(core) + suffix
    expect(shareView(core, raw, () => base + '#panel=rasters', true)).toMatchObject({ hash: raw, url: base + raw })
    const sessions = plotSessions(raw)
    expect(sessions.rasters.initialHash).toBe(raw)
    expect(sessions.dates.initialHash).toBe('')
    sessions.rasters.local = { name: 'private.tif' }
    expect(plotSessions(raw).rasters.local).toBeUndefined()
    for (const key of ['rsActive=local-1', 'rsGap=-3', 'rsMode=custom', 'rsView=NaN', 'file=1', 'svreverse=1']) {
      expect(validateViewCode(core, '#plot=1-19&panel=rasters&' + key)).toHaveProperty('error')
    }
    const file = { ...core, id: 'local' }
    expect(validateViewCode(file, code(file) + suffix)).toHaveProperty('error')
  })

  it('restores source voxel slices and published cell addresses only on a compatible grid', () => {
    const voxels = hydrateSourceVoxels(
      {
        metric: 'point_count',
        voxel_size_m: [0.5, 0.5, 0.5],
        grid: { width: 2, height: 1, transform: [10, 0.5, 0, 20, 0, -0.5] },
        band_count: 2,
        height_reference: 'metres above DTM',
        domain_cells: { valid: 2, excluded: 0, invalid_dtm: 0 },
        point_accounting: {
          read: 83,
          nonfinite: 0,
          excluded_domain: 0,
          invalid_dtm: 0,
          negative_height: 0,
          included: 83,
        },
        occupied_voxels: 3,
        nodata: 4294967295,
        validity_mask: { '0': 'excluded', '1': 'valid', '2': 'invalid DTM' },
        noise_mask_applied_to_counts: false,
      },
      [0, 50, 1, 30, 3, 3],
    )
    const plot = { ...core, id: '3792', voxels }
    const suffix = '&panel=counts&svmode=centres&svcounts=25%2C40&svreverse=1&svcell=1'
    const raw = code(plot) + suffix
    // That page drew its voxels alone, and the scene that replaced it starts the same way.
    const hash = raw.replace('&shape=', '&noPoints=1&shape=')
    expect(shareView(plot, raw, () => base + '#panel=counts', true)).toEqual({ hash, url: null, embed: null })
    expect(validateViewCode(plot, hash)).toEqual({ hash })
    expect(validateViewCode(plot, raw.replace('svcell=1', 'svcell=3'))).toHaveProperty('error')
    expect(validateViewCode(plot, raw.replace('svcell=1', 'svcell=2'))).toHaveProperty('error')
    expect(validateViewCode(core, code(core) + suffix)).toHaveProperty('error')
  })

  it('restores the active comparison product and rejects unavailable products and mixed panel codes', () => {
    for (const id of ['3792', '3793']) {
      const plot = { ...core, id }
      for (const product of ['surveys', 'tiles', 'rasters', 'profiles']) {
        const raw = code(plot) + '&panel=dates&product=' + product
        expect(shareView(plot, raw, () => base, false)).toEqual({ hash: raw, url: null, embed: null })
        expect(validateViewCode(plot, raw + '&rsMode=flat')).toHaveProperty('error')
      }
      expect(validateViewCode(plot, code(plot) + '&panel=dates&product=bad')).toHaveProperty('error')
    }
    expect(validateViewCode(core, code(core) + '&panel=dates&product=surveys')).toHaveProperty('error')
  })

  it('requires the same detail tile', () => {
    const detail = { ...core, id: 'nazko', detailTile: 7, tiles: [] }
    expect(validateViewCode(detail, code(detail))).toEqual({ hash: code(detail) })
    expect(validateViewCode(detail, '#plot=nazko&detail=8')).toHaveProperty('error')
    expect(validateViewCode(detail, '#plot=nazko')).toHaveProperty('error')
  })

  it('refuses truncated, ambiguous, malformed or incompatible inputs', () => {
    const prefix = '#plot=1-19&'
    for (const input of [
      '',
      base + code(core),
      '#plot=2-20',
      '#plot=1-19\n&return=8',
      ...[
        'v=2',
        'file=1',
        'v=1&v=1',
        'panel=catalog',
        'model=missing',
        'zoom=0',
        'color=rgb',
        'return=1',
        'hidden=1%2Cbad',
        'view=tiles',
        'field=bad',
        'url=https%3A%2F%2Fexample.com',
        'h=9,2',
        'az=Infinity',
        'size=' + '0'.repeat(MAX_CODE),
      ].map((tail) => prefix + tail),
    ])
      expect(validateViewCode(core, input)).toHaveProperty('error')
  })
})
