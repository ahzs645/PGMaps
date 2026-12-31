import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { validatePackage } from './validation'
import { checkHole } from './checks'
import { highestByHole } from './summary'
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

  it('never creates an interval from a missing end or a zero length, or turns qualifiers into grades', () => {
    const data = readPackage(
      zip(
        files({
          'logs-01.csv': 'id,from,to,group,unit\n7,5,5,2,Vein\n7,5,4,2,Tuff\n',
          'assays-01.csv': 'id,from,to,Au,Ag,Cu,Mo,Zn,Pb\n7,,3,90,,,,,\n7,-1,1,80,,,,,\n7,2,4,<1,0,-9, ,3,\n',
        }),
      ),
    )
    const sites = readSites(data)
    const hole = readHole(data, sites[0])
    expect(hole.log).toEqual([])
    expect(hole.invalidDepths).toBe(4)
    expect(hole.invalidGrades).toBe(2)
    expect(hole.assays).toEqual([{ from: 2, to: 4, values: [null, 0, null, null, 3, null] }])
    expect(highestByHole(data).get('h7')).toEqual(hole.assays[0].values)
    expect(checkHole(sites[0], hole, sites).map((f) => f.title)).toEqual(
      expect.arrayContaining(['invalid depths', 'unreadable grades']),
    )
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

describe('package interpolation checks', () => {
  it('hides a whole hole at all reaches and pools counts only after testing within each report', () => {
    // Holes in report 33 are 20 m apart. A fourth hole is near them but in its own report.
    const data = readPackage(
      zip(
        files({
          'collars.csv':
            'id,ar,name,lon,lat,elev,az,dip,len,type,date,rel,flags,nl,na\n' +
            [7, 8, 9, 10]
              .map(
                (id, i) => `${id},${id === 10 ? 49 : 33},DH-${id},-123,${54 + i * 0.00018},700,90,-90,10,DD,,3,0,0,1`,
              )
              .join('\n'),
          'assays-01.csv':
            'id,from,to,Au,Ag,Cu,Mo,Zn,Pb\n7,0,10,1,,,,,\n8,0,10,1,,,,,\n9,0,10,1,,,,,\n10,0,10,1,,,,,\n',
          'logs-01.csv': 'id,from,to,group,unit\n',
        }),
      ),
    )
    const progress: number[][] = []
    const { inputs, results, examples } = validatePackage(data, (done, total) => progress.push([done, total]))
    expect(progress).toEqual([[2, 2]])
    expect(inputs).toMatchObject({ holes: 4, reports: 2, assays: 4 })
    expect(results).toHaveLength(72)
    const gold = results.filter(({ metal, cutoff }) => metal === 'Au' && cutoff === 0.1)
    expect(gold.map((r) => [r.reach, r.testedHoles, r.compared, r.coverage])).toEqual([
      [25, 1, 5, 0.25],
      [50, 3, 15, 0.75],
      [100, 3, 15, 0.75],
    ])
    expect(gold[0]).toMatchObject({ available: 20, precision: 1, recall: 1, solidReports: 0 })
    expect(examples[0].map((row) => row[1])).toEqual(['h7', 'h7', 'h7'])
    expect(examples[1].map((row) => row[1])).toEqual(['', '', ''])
    expect(results.find((r) => r.metal === 'Ag')).toMatchObject({ coverage: null, precision: null, recall: null })
    expect(results.find((r) => r.metal === 'Au' && r.cutoff === 2)).toMatchObject({ recall: null, measured: 0 })
  })
})

describe('optional physical pages and figure data', () => {
  const source = 'https://apps.nrs.gov.bc.ca/pub/aris/Report/33.pdf/#page=4'
  it('keeps traced cross sections while reading optional report figures', () => {
    const data = readPackage(
      zip(
        files({
          'sections.csv': 'ar,section,line,kind,name,lon,lat,elev\n33,1,1,trace,Example,-123,54,700\n',
          'figures-33.json': '[{"title":"Local figure"}]',
        }),
      ),
    )
    expect(data.sections?.rows).toEqual([['33', '1', '1', 'trace', 'Example', '-123', '54', '700']])
    expect(data.figures?.('33')).toEqual([{ title: 'Local figure' }])
    expect(data.table('sections')).toBe(data.sections)
    expect(readPackage(zip(files())).sections).toBeNull()
  })

  it('uses optional columns after the required ones, and keeps unrelated files out of the result', async () => {
    const entries = files({
      'figures-33.json': '[{"title":"Local figure"}]',
      'figures-34.json': '{',
      'collars.csv':
        'id,ar,name,lon,lat,elev,az,dip,len,type,date,rel,flags,nl,na,source,position,datum,zone,easting,northing\n7,33,DH-1,-123,54,700,90,-60,50,DD,,3,0,1,1,' +
        source +
        ',Review,NADe,10N,500000,6000000\n8,33,DH-2,-123,54,700,90,-60,50,DD,,3,0,1,1,' +
        source +
        ',Reported,Nad83,10n,500000,6000000\n',
      'assays-01.csv':
        'id,from,to,Au,Ag,Cu,Mo,Zn,Pb,tag,source,limitCu,check\n7,1,2,1,,0,,,,A00,' + source + ',3,matched\n',
      'logs-01.csv': 'id,from,to,group,unit,source\n7,1,2,0,Dyke,' + source + '\n',
    })
    const unpacked = Object.entries(entries).map(([name, content]) => ({
      file: new Blob([content]),
      path: 'example/' + name,
    }))
    const data = readPackage(await packageBytes(unpacked))
    expect(data.figures?.('33')).toEqual([{ title: 'Local figure' }])
    expect(data.figures?.('35')).toBeUndefined()
    expect(data.figures?.('../33')).toBeUndefined()
    expect(() => data.figures?.('34')).toThrow(PackageError)
    const [a, b] = readSites(data)
    expect(a.grid).toBeUndefined()
    expect(b).toMatchObject({
      source,
      position: 'Reported',
      grid: { datum: 'NAD83', zone: '10N', easting: 500000, northing: 6000000 },
    })
    const { log, assays } = readHole(data, a)
    expect(log[0].source).toBe(source)
    expect(assays[0].evidence).toMatchObject({ source, tag: 'A00', check: 'matched' })
    expect(assays[0].evidence?.limits?.[2]).toBe(3)
  })
})
