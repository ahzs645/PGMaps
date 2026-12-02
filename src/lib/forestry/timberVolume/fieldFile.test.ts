import { describe, expect, it } from 'vitest'
import { readFieldFile } from './fieldFile'

describe('reading a field file', () => {
  it('reads FAIB tree detail columns as trees, with its expansion and live/dead', () => {
    const f = readFieldFile(
      'SITE_IDENTIFIER,CLSTR_ID,PLOT,SPECIES,DBH,HEIGHT,LV_D,PHF_TREE\n1,1-M1,I,PLI,24.5,21.3,L,25.0168\n1,1-M1,I,SX,12,,D,100.07\n',
    )
    expect(f.kind).toBe('trees')
    if (f.kind !== 'trees') return
    expect(f.trees[0]).toMatchObject({
      plot: '1-M1 / I',
      species: 'PLI',
      dbhCm: 24.5,
      heightM: 21.3,
      live: true,
      perHa: 25.0168,
    })
    expect(f.trees[1]).toMatchObject({ heightM: null, live: false })
    expect(f.perHaColumn).toBe('PHF_TREE')
    expect(f.clusterColumn).toBe('CLSTR_ID')
  })

  it('reads plot volumes with their coordinates, and says what is missing', () => {
    const f = readFieldFile('plot,lon,lat,m3/ha\nA,-122.8,53.9,210\nB,-122.81,53.91,\n"C, north",-122.82,53.92,180\n')
    expect(f).toMatchObject({ kind: 'plots', skipped: 1, volumeColumn: 'm3/ha' })
    if (f.kind === 'plots') expect(f.plots[1]).toEqual({ id: 'C, north', lonLat: [-122.82, 53.92], m3ha: 180 })
    expect(() => readFieldFile('name,value\na,1\n')).toThrow(/No plot column/)
    expect(() => readFieldFile('plot,value\na,1\n')).toThrow(/Neither trees/)
  })
})
