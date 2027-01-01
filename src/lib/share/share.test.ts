import { describe, expect, it } from 'vitest'
import { readFieldLink } from '@/lib/fieldNotes/links'
import { decodeOutdoorsPlanToken } from '@/maps/outdoors/plan'
import { decodeScoreBuilderShareState } from '@/maps/scorebuilder/lib/shareState'
import config from '@/config/site.json'
import { SITE } from '@/lib/mapApps/links'
import { SITE_CONFIG, parseSiteConfig, siteHost } from '@/lib/siteConfig'
import {
  LINK_MAX_CHARS,
  ShareTooLargeError,
  phoneShareLink,
  readShareFile,
  readShareLink,
  shareFileText,
  shareLink,
  shareLinkFormat,
  type ShareEnvelope,
} from './envelope'

// Tokens made by each older format's own encoder on 19 December 2026. They must keep decoding the
// same: links people already sent must still open.
const GOLDEN = {
  plan: '1.lz.N4IgzgxgFgpgtgQxALhABwOaLWAdAIwgFoB7AVwBcATEkgJzCLQBsEA7EAGhADcYGAliQ7IAjNzYI4MFCADiJZlRhsABC3ZcQCCBQE8BFAJ6yoZNhS1g0MCAJhhZVigjoUAIggozUWlVU9vJwkSb0dfbgB3ODJwgG0AXSiEIzQSAQt40AEqWUjRLUlpWQBhKTQtAGsM3NQIcq1mNgwUIlEAJnbcAFZuVktkboAWXFEAXySQOnIwlETuVxgEeISxoA',
  score:
    '1.lz.N4IgbgpgTgzglgewHYgFwEYA0IBGCCuSAJgIZQCeAygVAMYRogAWEJANgC5MjYvtcAhAsTLkAMhEhtGbJiR4h6SGPhhDCpChKmNSCiEhI42EIgBESHEtXx0IMNAG0AuthgQTtDqYByEDgDuCFAA1g6ojiDyriABEHAA5kwc4cAAvmlAA',
  field:
    'https://pgmaps.ahmadjalil.com/explorer#field=v1.eJw1jkEOAiEMRa9i_pohgBnN9AJewJUTFsQhhohgtCsJdxcwJt289Pf1F1zdw78cqCCmG2jSxsjjLBAdg-a9XLTAB6RNFUiZ_Ru0FtxD2kB45pAYAj0Lo8yhnU96OStFY6RS6tL2HDj6Fjk59g27p1OOm0-7QeLn6vb132F8t7ba-gU8-y7R',
}

describe('the site config', () => {
  it('is the one origin SITE and share links use', () => {
    expect(SITE).toBe(config.origin)
    expect(SITE_CONFIG.origin).toBe('https://pgmaps.ahmadjalil.com')
    expect(siteHost()).toBe('pgmaps.ahmadjalil.com')
    expect(shareLink({ v: 1, kind: 'library-list', data: {} }).startsWith(config.origin + config.sharePath + '#')).toBe(
      true,
    )
  })
  it('refuses an origin with a path, a slash or plain http', () => {
    const base = { origin: 'https://example.org', sharePath: '/s', appleAppIds: [] }
    expect(parseSiteConfig(base).origin).toBe('https://example.org')
    for (const origin of ['http://example.org', 'https://example.org/', 'https://example.org/app'])
      expect(() => parseSiteConfig({ ...base, origin })).toThrow()
  })
})

describe('older share formats still decode', () => {
  it('reads an outdoors plan token', async () => {
    const plan = await decodeOutdoorsPlanToken(GOLDEN.plan)
    expect(plan?.name).toBe('Golden plan')
    expect(plan?.waypoints[0]).toMatchObject({ name: 'Camp', kind: 'camp', lng: -122.5, lat: 54.1 })
  })
  it('reads a score builder token', async () => {
    const state = await decodeScoreBuilderShareState(GOLDEN.score)
    expect(state).toMatchObject({ version: 1, boundarySource: 'health', selectedNetworks: ['a'] })
  })
  it('reads a field notes link, on the site and on the phone', () => {
    const share = readFieldLink(GOLDEN.field, () => 'new')
    expect(share.notes?.[0]).toMatchObject({ id: 'new', title: 'Gate', note: 'Golden note' })
    const phone = 'pgmaps-field://field#' + GOLDEN.field.split('#')[1]
    expect(readFieldLink(phone, () => 'new').camera).toEqual({ lng: -122.75, lat: 53.91, z: 12 })
  })
  it('tells each format apart without decoding', () => {
    expect(shareLinkFormat(GOLDEN.field)).toBe('field-notes')
    expect(shareLinkFormat(`${SITE}/dev/outdoors?s=${GOLDEN.plan}`)).toBe('outdoors-plan')
    expect(shareLinkFormat(`${SITE}/score-builder?view=x&s=${GOLDEN.score}`)).toBe('score-builder')
    expect(shareLinkFormat(`${SITE}/s#share=v1.abc`)).toBe('envelope')
    expect(shareLinkFormat(`${SITE}/foodmap?s=1`)).toBeNull()
  })
})

describe('the share envelope', () => {
  const envelope: ShareEnvelope = { v: 1, kind: 'library-list', data: { id: 'abc', name: 'Lakes', items: [] } }

  it('round-trips through a link, the phone schemes and a file', () => {
    const link = shareLink(envelope)
    expect(link).toMatch(/^https:\/\/pgmaps\.ahmadjalil\.com\/s#share=v1\.[A-Za-z0-9_-]+$/)
    expect(readShareLink(link)).toEqual(envelope)
    expect(readShareLink(phoneShareLink(link))).toEqual(envelope)
    expect(readShareLink(phoneShareLink(link, 'pgmaps-field-dev'))).toEqual(envelope)
    expect(readShareLink('#' + link.split('#')[1])).toEqual(envelope)
    expect(readShareFile(shareFileText(envelope))).toEqual(envelope)
  })

  it('refuses another host, another path, a changed byte and a newer version', () => {
    const link = shareLink(envelope)
    const token = link.split('#share=v1.')[1]
    expect(() => readShareLink('https://evil.example/s#share=v1.' + token)).toThrow()
    expect(() => readShareLink(SITE + '/explorer#share=v1.' + token)).toThrow()
    expect(readShareLink('http://127.0.0.1:5173/s#share=v1.' + token, ['http://127.0.0.1:5173'])).toEqual(envelope)
    const flipped = token.slice(0, -3) + (token.at(-3) === 'A' ? 'B' : 'A') + token.slice(-2)
    expect(() => readShareLink(SITE + '/s#share=v1.' + flipped)).toThrow()
    expect(() => readShareFile(JSON.stringify({ ...envelope, v: 2 }))).toThrow(/newer PGMaps/)
    expect(() => readShareFile(JSON.stringify({ ...envelope, kind: 'other' }))).toThrow()
  })

  it('says a share is too large for a link instead of making a long one', () => {
    const big: ShareEnvelope = {
      v: 1,
      kind: 'library-list',
      data: Array.from({ length: 3000 }, (_, i) => `${i}-${(i * 7919) % 10007}-${Math.sin(i)}`),
    }
    expect(() => shareLink(big)).toThrow(ShareTooLargeError)
    expect(shareLink(envelope).length).toBeLessThanOrEqual(LINK_MAX_CHARS)
  })
})
