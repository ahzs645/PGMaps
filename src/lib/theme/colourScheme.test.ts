import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INTERFACE_PAINT_STORAGE_KEY, interfaceThemeVariables, themePresets } from '@/lib/interfaceTheme'
import { COLOUR_SCHEME_STORAGE_KEY, applyColourScheme, parseColourScheme, resolveColourScheme } from './colourScheme'

// Each entry page sets the scheme before the first paint with a script of its own. It must read the
// same key and settle every stored value as the provider does, or a reload paints one scheme and
// then switches to the other. A repository exported from PGMaps holds only its own page.
const ENTRIES = [
  { page: 'index.html', key: COLOUR_SCHEME_STORAGE_KEY },
  { page: 'standalone/forestry-road-design/index.html', key: 'forestry-road-design-theme' },
  { page: 'standalone/trace/index.html', key: 'trace-theme' },
].filter(({ page }) => existsSync(page))

function bootScript(page: string) {
  const html = readFileSync(page, 'utf8')
  const head = html.slice(0, html.indexOf('</head>'))
  const scripts = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1])
  expect(scripts, `${page} sets the scheme in one inline script in its head`).toHaveLength(1)
  return scripts[0]
}

function fakeRoot(initial: string[]) {
  const classes = new Set(initial)
  const properties = new Map<string, string>()
  const attributes = new Set<string>()
  return {
    classes,
    properties,
    attributes,
    classList: {
      add: (token: string) => void classes.add(token),
      remove: (...tokens: string[]) => tokens.forEach((token) => classes.delete(token)),
    },
    style: { colorScheme: '', setProperty: (name: string, value: string) => void properties.set(name, value) },
    setAttribute: (name: string) => void attributes.add(name),
  }
}

function runBoot(script: string, stored: Record<string, string>, systemDark: boolean) {
  const root = fakeRoot(['light'])
  const run = new Function('localStorage', 'matchMedia', 'document', script) as (...args: unknown[]) => void
  run(
    { getItem: (key: string) => stored[key] ?? null },
    (query: string) => ({ matches: query === '(prefers-color-scheme: dark)' && systemDark }),
    { documentElement: root },
  )
  return root
}

describe('the boot script and the provider', () => {
  for (const { page, key } of ENTRIES) {
    const script = bootScript(page)
    for (const stored of ['light', 'dark', 'system', undefined, 'sepia']) {
      for (const systemDark of [false, true]) {
        it(`${page}: stored ${stored ?? 'nothing'}, system ${systemDark ? 'dark' : 'light'}`, () => {
          const booted = runBoot(script, stored === undefined ? {} : { [key]: stored }, systemDark)
          const expected = fakeRoot(['light'])
          applyColourScheme(expected, resolveColourScheme(parseColourScheme(stored, 'system'), systemDark))
          expect([...booted.classes]).toEqual([...expected.classes])
          expect(booted.style.colorScheme).toBe(expected.style.colorScheme)
        })
      }
    }

    it(`${page}: puts the Appearance theme's colours on before the module runs`, () => {
      const variables = interfaceThemeVariables(themePresets.Coast)
      const paint = JSON.stringify({ variables: { ...variables, color: 'red' }, themed: true })
      const booted = runBoot(script, { [key]: 'dark', [INTERFACE_PAINT_STORAGE_KEY]: paint }, false)
      expect(Object.fromEntries(booted.properties)).toEqual(variables)
      expect([...booted.attributes]).toEqual(['data-interface-theme'])
      expect([...booted.classes]).toEqual(['dark'])
    })

    it(`${page}: a damaged copy of the theme leaves the scheme set`, () => {
      const booted = runBoot(script, { [key]: 'dark', [INTERFACE_PAINT_STORAGE_KEY]: '{' }, false)
      expect([...booted.classes]).toEqual(['dark'])
      expect(booted.properties.size).toBe(0)
    })

    it(`${page}: a key from another entry is not read`, () => {
      // Another entry's key, or PGMaps' own where this repository holds one page.
      const other = ENTRIES.find((entry) => entry.key !== key)?.key ?? COLOUR_SCHEME_STORAGE_KEY
      const booted = runBoot(script, { [other]: 'dark' }, false)
      expect([...booted.classes]).toEqual(['light'])
    })
  }

  it('a refused storage leaves the page as it is', () => {
    const run = new Function('localStorage', 'matchMedia', 'document', bootScript(ENTRIES[0].page)) as (
      ...args: unknown[]
    ) => void
    const root = fakeRoot([])
    expect(() =>
      run(
        {
          getItem: () => {
            throw new Error('denied')
          },
        },
        () => ({ matches: true }),
        { documentElement: root },
      ),
    ).not.toThrow()
    expect([...root.classes]).toEqual([])
  })
})

describe('parseColourScheme', () => {
  it('keeps the three values next-themes stored and nothing else', () => {
    expect(parseColourScheme('dark', 'system')).toBe('dark')
    expect(parseColourScheme('system', 'light')).toBe('system')
    expect(parseColourScheme('', 'system')).toBe('system')
    expect(parseColourScheme(null, 'light')).toBe('light')
  })
})
