/**
 * The DEM a page reads when it opened with no network (`docs/offline-packs.md`, **The web**). A pack
 * keeps the AWS Terrarium tiles, the one elevation source whose terms allow keeping an area ahead;
 * a map whose own DEM is another host's (Mapterhorn on the ski hills) reads those instead. Decided
 * once, when the page's code loads, so no source is swapped under a running map.
 */
import { TERRAIN_ATTRIBUTION } from '@pgmaps/geo-toolkit/terrain/terrain'
import { demForPage, packDem, type DemSource } from '../webPacks'

/** The pack's elevation tiles as a map DEM (z ≤ 12, 256-pixel Terrarium PNGs). */
export const PACK_DEM: DemSource = packDem(TERRAIN_ATTRIBUTION)

const openedOffline = typeof navigator !== 'undefined' && navigator.onLine === false

/** True when this page's code loaded with the browser offline. */
export const pageOpenedOffline = () => openedOffline

/** `own` while online; `PACK_DEM` when the page opened offline. */
export function pageDem<T extends DemSource>(own: T): T | DemSource {
  return demForPage(!openedOffline, own, PACK_DEM)
}
