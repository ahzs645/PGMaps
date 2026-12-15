import { areaLevels } from '@/lib/mapApps/boundaries'
import type { Dataset, readDataset } from '../maps/datasets'
import { validCamera } from '@/lib/mapApps/links'
import { bcOverview } from './coverage'
import { selectArea, supportsAreaData, validBounds, type AreaMapId, type Selection, type View } from './area'

export type CatalogueRequest = {
  mode: AreaMapId
  current?: Dataset
  unfiltered?: Dataset['places']
  basemapOnly?: boolean
}

/** The extent belongs to the visible map. Filters and source versions belong to the
 * requested map. Browsing another destination must not switch maps or alter recents. */
export async function catalogueSelection(
  view: View | undefined,
  { mode, current, basemapOnly }: CatalogueRequest,
  signal: AbortSignal,
  read: typeof readDataset,
): Promise<{ selection: Selection; records?: Dataset['places']; noView: boolean }> {
  // Full data and library boundaries work even when the live map has not
  // mounted or the viewport spans the date line. Never offer a fake viewport.
  const noView = !view || !validBounds(view.bounds) || !validCamera(view.camera)
  const extent = !view || noView ? bcOverview : view
  if (basemapOnly || !supportsAreaData(mode))
    return {
      selection: {
        ...extent,
        mode,
        places: [],
        reason: !supportsAreaData(mode) ? 'This map supports basemap downloads only.' : undefined,
      },
      noView,
    }
  const data = current ?? (await read(mode, signal, areaLevels(mode)?.[0]))
  if (signal.aborted) throw Error('Cancelled')
  // Keep the filtered source in memory for pans. Only the selection is written
  // to a download or its resume checkpoint.
  return {
    selection: { ...selectArea(extent, mode, data.places, data.note), versions: data.versions },
    noView,
    records: data.places,
  }
}
