import { areaLevels } from '@/lib/mapApps/boundaries'
import type { Dataset, readDataset } from '../maps/datasets'
import { selectArea, supportsAreaData, validateView, type AreaMapId, type Selection, type View } from './area'

export type CatalogueRequest = { mode: AreaMapId; current?: Dataset }

/** The extent belongs to the visible map. Filters and source versions belong to the
 * requested map. Browsing another destination must not switch maps or alter recents. */
export async function catalogueSelection(
  view: View,
  { mode, current }: CatalogueRequest,
  signal: AbortSignal,
  read: typeof readDataset,
): Promise<{ selection: Selection; records?: Dataset['places'] }> {
  validateView(view)
  if (!supportsAreaData(mode)) return { selection: selectArea(view, mode, []) }
  const data = current ?? (await read(mode, signal, areaLevels(mode)?.[0]))
  if (signal.aborted) throw Error('Cancelled')
  // Keep the filtered source in memory for pans. Only the selection is written
  // to a download or its resume checkpoint.
  return {
    selection: { ...selectArea(view, mode, data.places, data.note), versions: data.versions },
    records: data.places,
  }
}
