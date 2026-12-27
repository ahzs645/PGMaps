import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { zipEntries } from './zipEntries'

const archive = async (compression: 'STORE' | 'DEFLATE') => {
  const zip = new JSZip()
  zip.file('Walk/IMG_1.HEIC', 'one '.repeat(500))
  zip.file('Walk/é.json', '{}')
  return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression, comment: 'From a drive' })])
}

it('opens each file of an archive on its own, packed or not', async () => {
  for (const way of ['STORE', 'DEFLATE'] as const) {
    const files = await zipEntries(await archive(way))
    expect(files.map(({ path }) => path)).toEqual(['Walk/IMG_1.HEIC', 'Walk/é.json'])
    expect(files[0].size).toBe(2000)
    expect(await (await files[0].open()).text()).toBe('one '.repeat(500))
    expect(await (await files[1].open()).text()).toBe('{}')
  }
})
it('refuses what is not a whole archive', async () => {
  await expect(zipEntries(new Blob(['nothing here']))).rejects.toThrow('not a whole ZIP')
  const cut = (await archive('STORE')).slice(0, 900)
  await expect(zipEntries(cut)).rejects.toThrow('not a whole ZIP')
})
