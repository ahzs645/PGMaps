import { escapeHtml } from '@/lib/escapeHtml'
import { sourceCode } from '../../columns/sourceSettings'
import { extraCode } from '../../extras/extraCode'
import { rasterCode, tilesFromLink } from '../../rasters/rasterSettings'
import { readSearch, searchCode } from '../../split/found'
import { isRevelstoke } from '../related/surveys'
import { comparisonProduct } from '../../viewChoices'
import type { Cloud } from '../../cloud'
import { readView, viewHash } from '../../viewState'

// readView consumes at most 2,000 characters after the hash. Reject longer input before parsing it.
export const MAX_CODE = 2001
const section = '&panel=section'
const tooLong = { error: 'View codes can contain up to 2,001 characters.' }
type Validation = { hash: string } | { error: string }

/** Only settings the active cloud can reproduce may reach the explorer's local navigation callback. */
export function validateViewCode(cloud: Cloud, input: string): Validation {
  const pasted = input.trim()
  if (pasted.length > MAX_CODE) return tooLong
  if (!/^#[a-zA-Z]+=[\w.,%+-]+(?:&[a-zA-Z]+=[\w.,%+-]+)*$/.test(pasted))
    return { error: 'Paste a PGMaps view code starting with #. Web addresses and HTML cannot be opened here.' }
  // Tiles once had a view of their own. They are raster sheets now.
  const code = tilesFromLink(cloud, pasted) ?? pasted
  const params = new URLSearchParams(code.slice(1))
  if (params.get('plot') !== cloud.id || params.get('detail') !== (cloud.detailTile?.toString() ?? null))
    return { error: 'Open the matching plot and tile before applying this code.' }
  const keys = [...params.keys()]
  if (new Set(keys).size !== keys.length) return { error: 'This code contains repeated settings.' }
  if (cloud.local && params.get('surface') === 'terrain') return { error: 'The local file has no terrain surface.' }

  // readView tolerates malformed URL parameters by replacing them with defaults. During an
  // explicit restore, reject each dropped or changed parameter instead of showing a different scene.
  const { state, camera, picked } = readView(cloud, code)
  let hash = viewHash(cloud, state, camera, picked)
  const search = readSearch(cloud, code)
  if (search) hash += searchCode(search)
  const panel = params.get('panel')
  // Survey comparison has scenes of its own, without the layers of this one.
  if (panel !== 'dates') hash += extraCode(cloud, code)
  if (panel === 'section' && state.filters.section) hash += section
  if (panel === 'counts' && cloud.voxels) hash += '&panel=counts' + sourceCode(cloud, code)
  if (panel === 'rasters' && !cloud.local && cloud.id !== 'local' && !cloud.detailTile)
    // The raster code says whether the returns are drawn.
    hash = hash.replace('&noPoints=1', '') + '&panel=rasters' + rasterCode(cloud, code)
  if (panel === 'dates' && isRevelstoke(cloud.id) && !cloud.detailTile)
    hash += '&panel=dates&product=' + comparisonProduct(code)
  if (hash.length > MAX_CODE) return tooLong
  const restored = new URLSearchParams(hash.slice(1))
  for (const [key, value] of params) {
    if (restored.get(key) !== value)
      return { error: 'A setting or selected return is unavailable for this plot. Check the code and the loaded data.' }
  }
  return { hash }
}

export function shareView(cloud: Cloud, code: string, link: () => string, canEmbed: boolean) {
  let page: URL | undefined
  try {
    page = new URL(link())
  } catch {
    // A standalone copy can always share its view code.
  }
  const panel = new URLSearchParams(page?.hash.slice(1)).get('panel')
  const result = validateViewCode(cloud, code + (panel === 'section' ? section : ''))
  if ('error' in result) return result
  const { hash } = result
  const publicCore = canEmbed && !cloud.local && /^\d{1,3}-\d{1,3}$/.test(cloud.id)
  if (
    !publicCore ||
    !page ||
    !['https:', 'http:'].includes(page.protocol) ||
    (typeof window !== 'undefined' && page.origin !== window.location.origin)
  )
    return { hash, url: null, embed: null }

  // Leave query parameters, credentials and unrelated fragments out of the generated URL.
  const url = page.origin + page.pathname + hash
  const src = escapeHtml(url)
  const embed = `<iframe title="PGMaps LiDAR explorer" src="${src}" width="100%" height="640" loading="lazy" referrerpolicy="no-referrer" allowfullscreen></iframe>`
  return { hash, url, embed }
}
