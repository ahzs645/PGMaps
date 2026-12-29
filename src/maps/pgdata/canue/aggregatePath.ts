import { CANUE_V2_AGGREGATES_BASE_URL } from '@/lib/mapApps/defaults'
export function aggregateFolderUrl(source: string, level: string) {
  return `${CANUE_V2_AGGREGATES_BASE_URL}/${source}/${level}/`
}

export function aggregateUrl(source: string, level: string, selection: { family: string; year: number }) {
  return `${aggregateFolderUrl(source, level)}${selection.family}_${selection.year}_aggregate.json`
}
