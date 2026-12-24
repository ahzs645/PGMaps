import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { packageBytes, PACKAGE_FORMAT, PackageError, partOf, readPackage } from './package'
import { readHole, readSites } from './sites'

const parts = Array.from({ length: 16 }, (_, index) => String(index).padStart(2, '0'))

/** A made-up package: two holes of report 33 (part 01), one report not digitized, one coal borehole. */
function files(change: Record<string, string | null> = {}): Record<string, string> {
  const all: Record<string, string | null> = {
    'manifest.json': JSON.stringify({ format: PACKAGE_FORMAT, version: 1, made: '2026-12-24' }),
    'reports.csv':
      'ar,year,lat,lon,work,holes,files,name\n33,1970,54,-123,1,2,0,"Example, North"\n34,1980,55,-124,3,0,2,Second\n35,1981,55,-124,2,0,0,No drilling\n',
    'collars.csv':
      'id,ar,name,lon,lat,elev,az,dip,len,type,date,rel,flags,nl,na\n7,33,DH-1,-123,54,700,90,-60,50,DD,1970-06-01,3,0,2,1\n8,33,DH-2,-123.001,54,,,,40,DD,,3,0,0,0\n',
    'coal.csv': 'year,lat,lon,name,prop,depth,type,rpt\n1975,55.1,-121,C-1,Example coal,120,,9\n',
    ...Object.fromEntries(parts.map((part) => [`logs-${part}.csv`, 'id,from,to,group,unit\n'])),
    ...Object.fromEntries(parts.map((part) => [`assays-${part}.csv`, 'id,from,to,Au,Ag,Cu,Mo,Zn,Pb\n'])),
    'logs-01.csv': 'id,from,to,group,unit\n7,0,10,0,Casing\n7,10,50,99,"Tuff, grey"\n17,0,5,2,Other hole\n',
    'assays-01.csv': 'id,from,to,Au,Ag,Cu,Mo,Zn,Pb\n7,10,12,0.5,,1200,,,\n',
    ...change,
  }
  return Object.fromEntries(Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null))
}
const zip = (contents: Record<string, string>, folder = '') =>
  zipSync(Object.fromEntries(Object.entries(contents).map(([name, text]) => [folder + name, strToU8(text)])))

describe('the drillhole package', () => {
  it('reads holes, reports without digitized holes and coal boreholes', () => {
    const data = readPackage(zip(files()))
    expect(data.made).toBe('2026-12-24')
    const sites = readSites(data)
    expect(sites.map((site) => site.id)).toEqual(['h7', 'h8', 'r34', 'c0'])
    expect(sites[0]).toMatchObject({ property: 'Example, North', year: 1970, azimuth: 90, dip: -60, hasLog: true })
    expect(sites[1]).toMatchObject({ year: null, azimuth: null, dip: null, elevation: null, hasAssay: false })
    expect(sites[2]).toMatchObject({ view: 'reports', files: 2 })
  })

  it('treats a stand-in elevation as unknown, and reads the other flags', () => {
    const heading = 'id,ar,name,lon,lat,elev,az,dip,len,type,date,rel,flags,nl,na'
    const collars = `${heading}\n7,33,DH-1,-123,54,0,90,-60,50,DD,,3,1,0,0\n8,33,DH-2,-123,54,5,90,30,50,DD,,3,14,0,0\n`
    const [guessed, flagged] = readSites(readPackage(zip(files({ 'collars.csv': collars }))))
    expect(guessed).toMatchObject({ elevation: null, underground: false, localAzimuth: false, bends: false })
    expect(flagged).toMatchObject({ elevation: 5, underground: true, localAzimuth: true, bends: true })
  })

  it('finds a hole in the part named by its report, not by its own number', () => {
    expect(partOf('33')).toBe('01')
    const data = readPackage(zip(files()))
    const hole = readHole(data, readSites(data)[0])
    expect(hole.log).toEqual([
      { from: 0, to: 10, group: 0, unit: 'Casing' },
      { from: 10, to: 50, group: 1, unit: 'Tuff, grey' },
    ])
    expect(hole.assays).toEqual([{ from: 10, to: 12, values: [0.5, null, 1200, null, null, null] }])
  })

  it('leaves out a record with no coordinates rather than placing it at 0, 0', () => {
    const coal = 'year,lat,lon,name,prop,depth,type,rpt\n1975,,,C-1,Example,120,,9\n'
    expect(readSites(readPackage(zip(files({ 'coal.csv': coal })))).some((site) => site.view === 'coal')).toBe(false)
  })

  it('reads a package whose folder was zipped again', () => {
    expect(readSites(readPackage(zip(files(), 'bc-drillholes-package/')))).toHaveLength(4)
  })

  it.each([
    ['a file that is not a zip', strToU8('hello, not a zip file at all'), /could not be read as a zip/],
    ['another zip', zip({ 'notes.csv': 'a\n1\n' }), /not the drillhole data package/],
    ['another manifest', zip(files({ 'manifest.json': '{"format":"other"}' })), /not the drillhole data package/],
    [
      'a later version',
      zip(files({ 'manifest.json': JSON.stringify({ format: PACKAGE_FORMAT, version: 2 }) })),
      /version 2/,
    ],
    ['a missing table', zip(files({ 'logs-07.csv': null })), /logs-07\.csv is missing/],
    ['a missing column', zip(files({ 'collars.csv': 'id,ar\n1,2\n' })), /collars\.csv has no name/],
  ])('refuses %s with a reason', (_, bytes, reason) => {
    expect(() => readPackage(bytes)).toThrow(PackageError)
    expect(() => readPackage(bytes)).toThrow(reason)
  })

  it('takes the zip, or the folder a browser unpacked it into', async () => {
    const zipped = zip(files())
    const file = (contents: string | Uint8Array) => new Blob([contents as BlobPart])
    expect(await packageBytes([{ file: file(zipped), path: 'package (1).zip' }])).toEqual(zipped)
    const folder = Object.entries(files()).map(([name, text]) => ({ file: file(text), path: `package/${name}` }))
    expect(readSites(readPackage(await packageBytes(folder)))).toHaveLength(4)
    await expect(packageBytes([{ file: file('x'), path: 'photo.jpg' }])).rejects.toThrow(PackageError)
  })
})
