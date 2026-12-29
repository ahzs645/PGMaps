import test from 'node:test'
import assert from 'node:assert/strict'
import { DEV_ORIGIN, externalLink, isTrustedPage, pageOrigin } from './trustedOrigin.ts'

test('only the built site, or in development only the loopback Vite origin, is trusted', () => {
  assert.equal(isTrustedPage('pgmaps://app/dev/forestry/road-design', false), true)
  assert.equal(isTrustedPage('pgmaps://lidarbc-cache/a.tif', false), false)
  assert.equal(isTrustedPage(`${DEV_ORIGIN}/dev`, false), false)
  assert.equal(isTrustedPage(`${DEV_ORIGIN}/dev`, true), true)
  assert.equal(isTrustedPage('pgmaps://app/', true), false)
  assert.equal(isTrustedPage('https://pgmaps.ahmadjalil.com/', true), false)
  assert.equal(pageOrigin(false), 'pgmaps://app')
})

test('external links are plain http(s) without credentials', () => {
  assert.equal(externalLink('https://lidar.gov.bc.ca/'), 'https://lidar.gov.bc.ca/')
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'https://a:b@example.com/', 'mailto:x@y', 'nonsense'])
    assert.equal(externalLink(url), null)
})
