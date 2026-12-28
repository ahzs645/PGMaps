import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readGqRegistry } from '@/lib/styleExchange/gq/registry'
import { readStyleFile } from '@/lib/styleExchange/readStyleFile'
import { assignGqRoles, fetchGqRegistry, GQ_REGISTRY_URL, GQ_ROLE_MATCHES, gqMatchedNames } from './gqStyles'
import { withFillerLayers } from '@/lib/styleExchange/gq/testdata/largeRegistry'
import { defaultChoice, importCandidates } from './styleImportCandidates'
import { addStyles, emptyRoadStyleLibrary, MAX_SAVED_STYLES, roleOverrides, STYLE_ROLES } from './styleLibrary'

const registryText = readFileSync(
  new URL('../../lib/styleExchange/gq/testdata/reg_main_excerpt.json', import.meta.url),
  'utf8',
)

describe('New Graph (gq) styles in the road style library', () => {
  const read = readGqRegistry(registryText)

  it('matches only roles that exist and whose symbol kind fits', () => {
    for (const match of GQ_ROLE_MATCHES) {
      const role = STYLE_ROLES.find((r) => r.role === match.role)!
      const symbol = read.layers.find((l) => l.id === match.layer)!.rules.find((r) => r.label === match.rule)!.symbol
      expect(symbol.kind).toBe(role.kind)
    }
    expect([...gqMatchedNames(read)]).toEqual([
      ['stream', 'Streams all: Stream'],
      ['fsr', 'Roads FTEN: Forest Service Road'],
      ['existingRoad', 'Roads FTEN: Road Permit / Special Use Permit'],
    ])
  })

  it('draws streams and roads with the saved gq symbols and leaves every other feature alone', () => {
    const reads = readStyleFile('reg_main.json', new TextEncoder().encode(registryText))
    const candidates = importCandidates(reads)
    const names = new Set(gqMatchedNames(read).values())
    // The names the matcher expects are the names the import list offers.
    for (const name of names) expect(candidates.some((c) => c.name === name)).toBe(true)
    const savedOn = '2026-12-20T00:00:00.000Z'
    const library = addStyles(
      emptyRoadStyleLibrary(),
      candidates.map((c) => ({ ...c, savedOn })),
    )
    const { library: next, roles } = assignGqRoles(library, library.styles, gqMatchedNames(read))
    expect(roles).toEqual(['stream', 'fsr', 'existingRoad'])
    const overrides = roleOverrides(next)
    expect(Object.keys(overrides).sort()).toEqual(['existingRoad', 'fsr', 'stream'])
    expect(overrides.fsr).toMatchObject({ kind: 'line', layers: [{ color: '#404040' }] })
  })

  it('takes the copy just saved when the library already holds one of the same name', () => {
    const candidates = importCandidates(readStyleFile('reg_main.json', new TextEncoder().encode(registryText)))
    const savedOn = '2026-12-20T00:00:00.000Z'
    const once = addStyles(
      emptyRoadStyleLibrary(),
      candidates.map((c) => ({ ...c, savedOn })),
    )
    const twice = addStyles(
      once,
      candidates.map((c) => ({ ...c, savedOn })),
    )
    const added = twice.styles.slice(once.styles.length)
    const { library } = assignGqRoles(twice, added, gqMatchedNames(read))
    expect(added.some((s) => s.id === library.roles.stream)).toBe(true)
  })

  it('ticks only the stream and road symbols of a registry over the library limit, so Save works', () => {
    // As large as the live registry: more symbols than a library holds.
    const text = withFillerLayers(registryText, 200)
    const reads = readStyleFile('reg_main.json', new TextEncoder().encode(text))
    const candidates = importCandidates(reads)
    expect(candidates.length).toBeGreaterThan(MAX_SAVED_STYLES)
    const matched = gqMatchedNames(reads[0].result!)
    const savedOn = '2026-12-20T00:00:00.000Z'
    // Saving everything on offer is refused, as it was before the fix.
    expect(() =>
      addStyles(
        emptyRoadStyleLibrary(),
        candidates.map((c) => ({ ...c, savedOn })),
      ),
    ).toThrow(/at most 200 styles/)
    const { keys, capped } = defaultChoice(candidates, MAX_SAVED_STYLES, new Set(matched.values()))
    expect(capped).toBe(false)
    const picked = candidates.filter((c) => keys.has(c.key))
    expect(picked.map((c) => c.name)).toEqual([
      'Streams all: Stream',
      'Roads FTEN: Forest Service Road',
      'Roads FTEN: Road Permit / Special Use Permit',
    ])
    const library = addStyles(
      emptyRoadStyleLibrary(),
      picked.map((c) => ({ ...c, savedOn })),
    )
    expect(assignGqRoles(library, library.styles, matched).roles).toEqual(['stream', 'fsr', 'existingRoad'])
  })

  it('ticks no more of another file than the library has room for', () => {
    const candidates = importCandidates(
      readStyleFile('reg_main.json', new TextEncoder().encode(withFillerLayers(registryText, 200))),
    )
    expect(defaultChoice(candidates.slice(0, 5), 200)).toMatchObject({ capped: false })
    expect(defaultChoice(candidates.slice(0, 5), 200).keys.size).toBe(5)
    const tight = defaultChoice(candidates, 12)
    expect(tight).toMatchObject({ capped: true })
    expect([...tight.keys]).toEqual(candidates.slice(0, 12).map((c) => c.key))
    expect(defaultChoice(candidates, 0).keys.size).toBe(0)
    // Names that are not offered fall back to the whole list, within the room.
    expect(defaultChoice(candidates, 3, new Set(['Nothing like this'])).keys.size).toBe(3)
  })

  it('fetches the pinned commit without credentials and says what went wrong', async () => {
    let asked: [string, RequestInit | undefined] | null = null
    const ok = (async (url: string, init?: RequestInit) => {
      asked = [url, init]
      return new Response(registryText)
    }) as typeof fetch
    expect(new TextDecoder().decode(await fetchGqRegistry(ok))).toBe(registryText)
    expect(asked![0]).toBe(GQ_REGISTRY_URL)
    expect(GQ_REGISTRY_URL).toMatch(/\/gq\/[0-9a-f]{40}\/inst\/registry\/reg_main\.json$/)
    expect(asked![1]).toEqual({ credentials: 'omit' })
    const missing = (async () => new Response('', { status: 404 })) as typeof fetch
    await expect(fetchGqRegistry(missing)).rejects.toThrow('GitHub answered 404')
    const offline = (async () => {
      throw TypeError('Failed to fetch')
    }) as typeof fetch
    await expect(fetchGqRegistry(offline)).rejects.toThrow(/could not be reached/)
  })
})
