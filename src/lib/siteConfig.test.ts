import { afterEach, describe, expect, it } from 'vitest'
import config, { APPLE_TEAM_ID, IOS_BUNDLE_ID } from '../../apps/mobile/app.config'
import { appleAppSiteAssociation } from './share/appLinks'
import { SITE_CONFIG, siteHost } from './siteConfig'

const variant = process.env.APP_VARIANT
afterEach(() => {
  if (variant === undefined) delete process.env.APP_VARIANT
  else process.env.APP_VARIANT = variant
})
const ios = (name: string) => {
  process.env.APP_VARIANT = name
  return config({ config: {} } as Parameters<typeof config>[0]).ios
}

describe('the site config and the phone app agree', () => {
  it('lists the team-signed app in the site association', () => {
    expect(SITE_CONFIG.appleAppIds).toEqual([`${APPLE_TEAM_ID}.${IOS_BUNDLE_ID}`])
    expect(appleAppSiteAssociation().applinks.details[0]).toEqual({
      appIDs: SITE_CONFIG.appleAppIds,
      components: [expect.objectContaining({ '/': SITE_CONFIG.sharePath })],
    })
  })

  it('claims the configured host only in the team-signed build', () => {
    expect(ios('production')?.associatedDomains).toEqual([`applinks:${siteHost()}`])
    expect(ios('production')?.bundleIdentifier).toBe(IOS_BUNDLE_ID)
    expect(ios('development')?.associatedDomains).toBeUndefined()
    expect(ios('preview')?.associatedDomains).toBeUndefined()
  })
})
