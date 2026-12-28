/**
 * The public site PGMaps' links point at (`src/config/site.json`): its origin, the path share links
 * open at and the iOS apps that may open those links instead of the browser. One place for the
 * origin: `SITE` (packages/map-apps/src/links.ts), share links (src/lib/share), the phone's
 * `associatedDomains` (apps/mobile/app.config.ts) and the built `apple-app-site-association`
 * (scripts/app-site-association.ts) all read it. Kept free of DOM, network and
 * `import.meta.env` so Node, the phone and the build can read it the same way.
 */
import config from '../config/site.json'

export interface SiteConfig {
  /** `https://host` with no path and no trailing slash. */
  origin: string
  /** The path a share link opens, such as `/s`. */
  sharePath: string
  /** `<team id>.<bundle id>` of each iOS app that may open share links. */
  appleAppIds: string[]
}

const ORIGIN = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/
const PATH = /^\/[a-z0-9-]+$/
const APP_ID = /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/

/** The checked config, or an error naming what is wrong with it. */
export function parseSiteConfig(value: unknown): SiteConfig {
  const record = typeof value === 'object' && value != null ? (value as Record<string, unknown>) : {}
  const { origin, sharePath, appleAppIds } = record
  if (typeof origin !== 'string' || !ORIGIN.test(origin))
    throw Error('site.json: origin must be https://host with no path or trailing slash.')
  if (typeof sharePath !== 'string' || !PATH.test(sharePath))
    throw Error('site.json: sharePath must be one lower-case path segment such as /s.')
  if (!Array.isArray(appleAppIds) || !appleAppIds.every((id) => typeof id === 'string' && APP_ID.test(id)))
    throw Error('site.json: appleAppIds must be <team id>.<bundle id> strings.')
  return { origin, sharePath, appleAppIds: [...appleAppIds] }
}

export const SITE_CONFIG: SiteConfig = parseSiteConfig(config)

/** The host universal links are tied to (`applinks:<host>`). No `URL`: React Native's lacks `host`. */
export function siteHost(site: Pick<SiteConfig, 'origin'> = SITE_CONFIG): string {
  return site.origin.slice('https://'.length)
}
