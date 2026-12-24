import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  MAP_PACKAGE_LIMITS,
  MAP_PACKAGE_SANDBOX,
  mapPackageDocument,
  readMapPackage,
  writeMapPackage,
} from './mapPackage'

const html = strToU8('<!doctype html><title>Island</title><script>document.title = "ran"</script>')
const packed = () => writeMapPackage({ name: 'Island', credits: 'Drawn for the test.' }, html)

describe('a map package', () => {
  it('reads back as it was written', async () => {
    const { info, html: read } = await readMapPackage(await packed())
    expect(info).toMatchObject({ type: 'pgmaps-map-package', name: 'Island', credits: 'Drawn for the test.' })
    expect(read).toEqual(html)
  })

  it('refuses a ZIP that is not one, or whose map is not the one it was made with', async () => {
    const members = unzipSync(await packed())
    await expect(readMapPackage(strToU8('not a zip'))).rejects.toThrow('not a map package ZIP')
    await expect(readMapPackage(zipSync({ 'theme.json': strToU8('{}') }))).rejects.toThrow('no map.json')
    await expect(readMapPackage(zipSync({ 'map.json': members['map.json'] }))).rejects.toThrow('missing')
    await expect(readMapPackage(zipSync({ ...members, 'map.html': strToU8('<p>Other') }))).rejects.toThrow(
      'not the map',
    )
    await expect(readMapPackage(zipSync({ ...members, 'map.json': strToU8('{"type":"x"}') }))).rejects.toThrow('type')
    await expect(readMapPackage(new Uint8Array(MAP_PACKAGE_LIMITS.zipBytes + 1))).rejects.toThrow('80 MB')
  })

  it('runs sealed: no origin of its own, and a policy before anything of the map', () => {
    expect(MAP_PACKAGE_SANDBOX).not.toContain('allow-same-origin')
    expect(MAP_PACKAGE_SANDBOX).not.toContain('allow-top-navigation')
    const [head, body] = mapPackageDocument(html)
    expect(head).toMatch(/^<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/)
    expect(head).toContain("default-src 'none'")
    expect(head).not.toMatch(/https?:|\*/)
    expect(body).toBe(html)
  })
})
