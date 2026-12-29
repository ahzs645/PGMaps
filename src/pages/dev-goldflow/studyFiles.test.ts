import { strToU8, zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { madeUpDays, madeUpGround, madeUpReaches } from '@/lib/goldflow/creek'
import { readStudy } from '@/lib/goldflow/study'
import { drawnFiles, pickedFiles, wingdamFiles } from './studyFiles'
import type { TerrainSession } from './terrainFiles'

const file = (path: string, text: string) => ({ path, file: new File([text], path.split('/').at(-1)!) })

it('finds files by the end of their path, the shallowest first', async () => {
  const { read, terrain } = await pickedFiles([
    file('study/old/derived/network.csv', 'old'),
    file('study/derived/network.csv', 'new'),
    file('study/daily.csv', 'days'),
    file('study/notes.txt', 'no'),
    file('study/derived/hillshade.tif', 'picture'),
    file('study/derived/elevation.tif', 'ground'),
  ])
  expect(await terrain!.file.text()).toBe('ground')
  expect(await read('derived/network.csv')).toBe('new')
  expect(await read('derived/daily.csv')).toBe('days')
  expect(await read('derived/logs.csv')).toBeNull()
})

it('opens a zip', async () => {
  const bytes = zipSync({ 'mine/derived/network.csv': strToU8('zipped'), 'mine/elevation.tif': strToU8('x') })
  const { read, terrain } = await pickedFiles([
    { path: 'mine.zip', file: new File([bytes as Uint8Array<ArrayBuffer>], 'mine.zip') },
  ])
  expect(await read('derived/network.csv')).toBe('zipped')
  expect(await terrain!.file.text()).toBe('x')
})

it('keeps what it fetched, and asks again after a failure', async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response('rows'))
    .mockResolvedValueOnce(new Response('', { status: 404 }))
  const { read } = wingdamFiles(fetcher)
  await expect(read('a.csv')).rejects.toThrow('could not be reached')
  expect(await read('a.csv')).toBe('rows')
  expect(await read('a.csv')).toBe('rows')
  expect(await read('b.csv')).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(3)
})

it('takes a lone terrain file whatever it is called, but does not guess between several', async () => {
  const [one, other] = [file('valley.tif', 'a'), file('hills.tif', 'b')]
  expect((await pickedFiles([one])).terrain!.name).toBe('valley.tif')
  expect((await pickedFiles([one, other])).terrain).toBeNull()
})

it('opens a drawn creek with the tables picked beside it, and never their reaches', async () => {
  const { read } = await pickedFiles([
    file(
      'daily.csv',
      'date,q_m3_s\n' +
        madeUpDays()
          .map(({ date, discharge }) => `${date},${discharge}\n`)
          .join(''),
    ),
    file('network.csv', 'not this one'),
    file('bed_profiles.csv', 'for other reaches'),
  ])
  const session = { label: 'valley.tif', ground: { grid: madeUpGround(), epsg: 3157 } } as unknown as TerrainSession
  const files = drawnFiles(session, madeUpReaches(), read)
  const study = await readStudy('terrain', files.read)
  expect(study).toMatchObject({ id: 'terrain', name: 'Creek drawn from valley.tif', epsg: 3157, located: true })
  expect(study.network.reaches).toHaveLength(madeUpReaches().length)
  expect(study.seasons[0].days).toHaveLength(madeUpDays().length)
  expect(await files.ground!.load()).toBe(session.ground)
})
