import { afterEach, describe, expect, it, vi } from 'vitest'
import theme from '../../../tests/fixtures/arcer-workspace-theme.json'
import { interfaceThemeVariables } from '@/lib/interfaceTheme'
import {
  canOpenThemeLink,
  desktopVariables,
  loadWorkspaceTheme,
  parseWorkspaceTheme,
  readWorkspaceTheme,
  workspaceThemeSource,
} from './workspaceTheme'

const page = 'https://projects.ahmadjalil.com/arcer/'
const manifest = `${page}theme.json`
const { light, dark, pro } = theme

afterEach(() => vi.unstubAllGlobals())

describe('workspace theme links', () => {
  it.each([page, 'project.ahmadjalil.com/arcer', 'https://ahzs645.github.io/arcer/', `${page}index.html?utm=a#dark`])(
    'resolves %s to the Pages artifact without reading its HTML',
    (source) => {
      expect(workspaceThemeSource(source)).toEqual({ link: page, manifest })
      expect(canOpenThemeLink(source)).toBe(true)
    },
  )

  it('allows other HTTPS pages and JSON files when the user chooses Load theme', () => {
    const link = 'https://example.com/my/theme/'
    expect(workspaceThemeSource(link.slice(0, -1))).toEqual({ link, manifest: `${link}theme.json` })
    const file = `${link}colours.json`
    expect(workspaceThemeSource(file)).toEqual({ link: file, manifest: file })
    expect(canOpenThemeLink(file)).toBe(false)
    expect(canOpenThemeLink(`${page}other`)).toBe(false)
    expect(canOpenThemeLink('https://projects.ahmadjalil.com.example.com/arcer/')).toBe(false)
  })

  it.each([
    '',
    'http://example.com',
    'file:///tmp/test',
    'javascript:alert(1)',
    'https://name:pw@example.org',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://192.168.10.1:8080',
    'host.local/theme',
    'https://example.org/' + 'x'.repeat(2048),
  ])('rejects unsafe or malformed addresses', (url) => {
    expect(() => workspaceThemeSource(url)).toThrow(/HTTPS/)
    expect(canOpenThemeLink(url)).toBe(false)
  })

  it('reads JSON without cookies, a referrer or redirects and maps both palettes to PGMaps tokens', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(theme))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    const loaded = await loadWorkspaceTheme(page, signal)
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      manifest,
      expect.objectContaining({
        signal,
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      }),
    )
    expect(loaded).toEqual({ link: page, theme })
    expect(interfaceThemeVariables(loaded.theme)).toMatchObject({
      '--interface-radius': '0.25rem',
      '--interface-light-muted-foreground': '0 0% 35.6863%',
      '--interface-dark-popover': '0 0% 14.1176%',
    })
  })

  it('bounds the response even with no content length and rejects an HTML fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('x'.repeat(16385)))
        .mockResolvedValueOnce(new Response('<!doctype html>'))
        .mockResolvedValueOnce(new Response(null, { status: 404 })),
    )
    const signal = new AbortController().signal
    await expect(loadWorkspaceTheme(page, signal)).rejects.toThrow(/16 KB/)
    await expect(loadWorkspaceTheme(page, signal)).rejects.toThrow(/valid PGMaps/)
    await expect(loadWorkspaceTheme(page, signal)).rejects.toThrow(/404/)
  })

  it('accepts only complete palettes, known styles and bounded corners', () => {
    for (const change of [
      { schema: 'other' },
      { css: 'body {}' },
      { style: 'arbitrary' },
      { radius: 0 },
      { radius: 4.5 },
      { light: { ...light, text: '#ffffff' } },
      { dark: { ...dark, primary: 'url(https://example.com)' } },
      { light: { ...light, card: '#123456; color:red' } },
      { dark: { primary: '#abc' } },
    ])
      expect(() => parseWorkspaceTheme({ ...theme, ...change })).toThrow()
  })

  it('maps only the desktop roles defined by Arcer and keeps plain themes usable', () => {
    expect(desktopVariables(parseWorkspaceTheme(theme))).toMatchObject({
      '--tv-selected': 'light-dark(#00ffff, #00ffff)',
      '--pro-accent': 'light-dark(#007ac2, #2493f2)',
    })
    const plain = parseWorkspaceTheme({ ...theme, pro: undefined, style: undefined })
    expect(plain.style).toBe('standard')
    expect(desktopVariables(plain)).toEqual({})
    for (const change of [
      { style: 'standard' },
      { pro: undefined },
      { pro: { light: pro.light } },
      { pro: { ...pro, light: { ...pro.light, 'pro-tab': 'url(https://example.com)' } } },
      { pro: { ...pro, dark: { ...pro.dark, 'tv-row': dark.text } } },
      { pro: { ...pro, dark: { ...pro.dark, 'tv-on-selected': '#00ffff' } } },
      { pro: { ...pro, light: { ...pro.light, customProperty: '#ffffff' } } },
    ])
      expect(() => parseWorkspaceTheme({ ...theme, ...change })).toThrow()
  })

  it('validates the cached theme and tolerates storage errors', () => {
    const getItem = vi
      .fn()
      .mockReturnValueOnce(JSON.stringify({ link: page, theme }))
      .mockReturnValueOnce(JSON.stringify({ link: page, theme: { ...theme, css: 'no' } }))
      .mockImplementation(() => {
        throw Error('Storage disabled')
      })
    vi.stubGlobal('localStorage', { getItem })
    expect(readWorkspaceTheme('key')).toEqual({ link: page, theme })
    expect(readWorkspaceTheme('key')).toBeNull()
    expect(readWorkspaceTheme('key')).toBeNull()
  })
})
