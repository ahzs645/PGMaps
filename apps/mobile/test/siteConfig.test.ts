import { afterEach, describe, expect, it } from 'vitest'
import config, { APPLE_TEAM_ID, IOS_BUNDLE_ID } from '../app.config'
import { appleAppSiteAssociation } from '@/lib/share/appLinks'
import { SITE_CONFIG, siteHost } from '@/lib/siteConfig'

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

  it.each(['production', 'development', 'preview'])('opens GPX copies as a viewer in %s', (variant) => {
    const plist = ios(variant)?.infoPlist
    expect(plist?.LSSupportsOpeningDocumentsInPlace).toBe(false)
    expect(plist?.CFBundleDocumentTypes).toContainEqual(
      expect.objectContaining({
        CFBundleTypeRole: 'Viewer',
        LSItemContentTypes: ['com.topografix.gpx'],
      }),
    )
    expect(plist?.UTImportedTypeDeclarations).toContainEqual(
      expect.objectContaining({
        UTTypeIdentifier: 'com.topografix.gpx',
        UTTypeTagSpecification: {
          'public.filename-extension': ['gpx'],
          'public.mime-type': ['application/gpx+xml'],
        },
      }),
    )
  })
})
