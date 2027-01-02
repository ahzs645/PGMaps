import { describe, expect, it } from 'vitest'
import { readStandalone, standaloneRedirect, type StandaloneSite } from './standalone'

const load = (tags: Record<string, string>) => readStandalone((key) => tags[key] ?? null)
const setup = (tags: Record<string, string>) => {
  const site = load(tags)
  if (!site || site === 'invalid') throw Error('Expected a configured standalone site')
  return (url: string) => standaloneRedirect(site, new URL(url, 'https://example.org'))
}
const publicHost = { 'pgmaps-public-photos': '1' }
const privateHost = { 'pgmaps-photo-library': '/photo-library/' }
const path = '/dev/indoor-maps'
const photos = path + '?view=photos'
describe('PGMaps standalone site routing', () => {
  it('keeps the ordinary site unchanged, including its inactive build marker', () => {
    expect(load({})).toBeNull()
    expect(load({ 'pgmaps-public-photos': 'off' })).toBeNull()
  })
  it('keeps public deep links and proposed cameras, never mounting another view', () => {
    const redirect = setup({ ...publicHost, ...privateHost })
    const proposal = photos + '&photo=sample#lat=53.89&lng=-122.81&bearing=82'
    expect(redirect(proposal)).toBeUndefined()
    expect(redirect(path + '/?view=photos&photo=sample')).toBeUndefined()
    expect(redirect(photos + '&hand=1&photo=sample&server=other&edit=1#pitch=2')).toBe(photos + '&photo=sample#pitch=2')
    for (const address of [
      '/',
      '/explorer',
      '/dev',
      '/projects/one',
      path,
      path + '/live',
      path + '/stats',
      path + '/classes?room=08-457',
      path + '?view=photo',
      path + '?view=walk',
      photos + '&view=walk',
    ]) {
      expect(redirect(address)).toBe(photos)
    }
  })
  it('retains the complete private campus workspace, including every photo tool', () => {
    const redirect = setup(privateHost)
    for (const suffix of [
      '',
      '/',
      '/stats',
      '/classes?room=08-457',
      '/live',
      '?view=walk',
      '?view=buildings',
      '?view=photos&desk=all',
      '?view=photos&hand=1',
      '?view=photo&photos=x,y',
      '?edit=paths',
      '?view=developer',
      '?view=study',
      '?view=offices',
    ]) {
      expect(redirect(path + suffix)).toBeUndefined()
    }
    for (const address of [
      '/',
      '/dev',
      '/foodmap',
      '/explorer',
      '/projects',
      '/airquality',
      path + '-other',
      path + '/other',
    ]) {
      expect(redirect(address)).toBe(path)
    }
  })
  it('can serve other tools with a menu, a home query and an exact list of paths', () => {
    const site: StandaloneSite = {
      title: 'Local maps',
      home: '/airquality?view=now',
      routes: ['/foodmap'],
      menu: [{ label: 'Food', to: '/foodmap' }],
    }
    const redirect = setup({ 'pgmaps-standalone': JSON.stringify(site) })
    expect(redirect('/foodmap?place=market')).toBeUndefined()
    expect(redirect('/airquality/')).toBeUndefined()
    expect(redirect('/foodmap/extra')).toBe(site.home)
    expect(redirect('/')).toBe(site.home)
  })
  it('fails closed on broken profiles, external destinations and unreachable homes', () => {
    for (const invalid of [
      '{',
      {},
      { home: '//elsewhere.org' },
      { home: '/dev/../explorer' },
      { home: '/example', allowedViews: ['photos'] },
      { home: '/example', menu: [{ label: 'More', to: '/other' }] },
    ]) {
      const content = typeof invalid === 'string' ? invalid : JSON.stringify({ title: 'One', ...invalid })
      expect(load({ 'pgmaps-standalone': content })).toBe('invalid')
    }
  })
})
