import { expect, it } from 'vitest'
// @ts-expect-error A plain Node script, without types.
import { forwardedHeaders } from '../scripts/https-dev.mjs'

it('tells Metro the https address the phone used, and drops what a caller claims about itself', () => {
  expect(
    forwardedHeaders(
      { host: 'mac.local', accept: '*/*', forwarded: 'host=elsewhere', 'x-forwarded-host': 'elsewhere' },
      'mac.local',
      '192.168.1.50',
    ),
  ).toEqual({ host: 'mac.local', accept: '*/*', forwarded: 'for="192.168.1.50";host="mac.local";proto=https' })
})
