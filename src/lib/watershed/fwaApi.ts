/**
 * The public FWA and bcfishpass API (pg_featureserv, Hillcrest Geographics), which answers any origin.
 *
 * Every request carries `client=pgmaps`. The server's cache keeps the first answer to a URL,
 * headers included, and an answer first asked for without an `Origin` (a script, a test) has no
 * `Access-Control-Allow-Origin`: a browser then refuses it. Seen on 17 December 2026 with
 * `fwa_watershedatmeasure`. The tag gives this app's URLs their own cache entries, which only
 * browsers fill. The server ignores the parameter.
 */
export const FWA_API = 'https://features.hillcrestgeo.ca/fwa'
export const BCFISHPASS_API = 'https://features.hillcrestgeo.ca/bcfishpass'
export const FWA_API_CLIENT = 'pgmaps'

/** A collection's or function's items URL with `params` and the client tag. */
export function fwaApiUrl(base: string, path: string, params: Record<string, string>): string {
  return `${base}/${path}/items.json?${new URLSearchParams({ ...params, client: FWA_API_CLIENT })}`
}
