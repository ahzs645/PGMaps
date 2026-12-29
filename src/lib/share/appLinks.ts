/**
 * The `apple-app-site-association` file the site serves at `/.well-known/`, made from
 * `src/config/site.json` at build time (scripts/app-site-association-plugin.ts): iOS opens a share
 * link (`<origin><sharePath>#share=…`) in PGMaps Field when it is installed, and in Safari when it
 * is not. Only the share path is claimed; every other page stays in the browser.
 */
import { SITE_CONFIG, type SiteConfig } from '../siteConfig'

export const APP_SITE_ASSOCIATION_PATH = '.well-known/apple-app-site-association'

export function appleAppSiteAssociation(site: Pick<SiteConfig, 'sharePath' | 'appleAppIds'> = SITE_CONFIG) {
  return {
    applinks: {
      details: [
        {
          appIDs: [...site.appleAppIds],
          components: [{ '/': site.sharePath, comment: 'Share links: a copy of a list, in the fragment.' }],
        },
      ],
    },
  }
}
