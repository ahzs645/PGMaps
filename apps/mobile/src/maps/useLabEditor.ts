import { DEFAULT_PERMUTATIONS } from '@/maps/scorebuilder/lib/spatialAutocorrelation'
import { useMemo, useState } from 'react'
import { useLabSpatialPattern } from '@/maps/scorebuilder/hooks/useLabSpatialPattern'
import { CLUSTER_COLORS, CLUSTER_LABELS, formatPermutationP } from '@/maps/scorebuilder/lib/spatialPatternView'
import type { Dataset } from './datasets'
import {
  calculateLab,
  labDate,
  labDefaults,
  labLinkDetails,
  labWebLink,
  readLabSelection,
  type LabSelection,
} from './labs'
import { acceptsStudy, projectStudy } from '../projects/projectStudy'
import type { Edits } from '../projects/model'

const empty: never[] = []

export type LabLink = { kind: string; level: string; params: URLSearchParams }

/** Keep each study area independent. Edits are applied before the workspace
 * computes the legend, filters, map, table, details and offline rows. */
export function useLabEditor(source: Dataset['lab'], saved?: Record<string, Edits>, link?: LabLink) {
  const [drafts, write] = useState<Record<string, { selection: LabSelection; link?: LabLink }>>({})
  const input = source?.input
  const key = input ? input.kind + '-' + input.level : ''
  const stored = useMemo(() => {
    if (input?.kind !== 'index') return
    const edit = saved?.[input.model.slug]
    return edit && acceptsStudy(input.model, edit, labDate) ? edit : undefined
  }, [input, saved])
  const requested = link && input?.kind === link.kind && input.level === link.level ? link : undefined
  const draft = drafts[key]?.link === requested ? drafts[key]?.selection : undefined
  const shared = useMemo(
    () => (input && requested ? readLabSelection(input, requested.params) : undefined),
    [input, requested],
  )
  const selection = useMemo(
    () => draft ?? (requested ? (shared ?? labDefaults) : stored ? { ...labDefaults, edits: stored } : labDefaults),
    [draft, stored, requested, shared],
  )
  const { edits, sparse, density, x, y, style, clusters, fdr, clusterVariable } = selection
  const model = useMemo(
    () => input && projectStudy(input.model, undefined, undefined, edits.recipes),
    [input, edits.recipes],
  )
  // Changes to the spatial analysis never repeat a score or regression pass.
  const scored = useMemo(() => {
    if (!source) return
    if (
      edits === labDefaults.edits &&
      !sparse &&
      density === labDefaults.density &&
      x === labDefaults.x &&
      y === labDefaults.y &&
      style === labDefaults.style
    )
      return source.initial
    return calculateLab(source.input, { ...labDefaults, edits, sparse, density, x, y, style }, model)
  }, [source, edits, sparse, density, x, y, style, model])
  const drawnRegionIds = useMemo(() => input?.spatial.map((region) => region.id), [input])
  const pattern = useLabSpatialPattern({
    drawnRegionIds,
    lab: input?.kind ?? 'index',
    regions: clusters && input ? input.spatial : empty,
    regionMetricRows: input?.model.rows ?? empty,
    scoredRegions: scored?.ranking ?? empty,
    correlationPoints: scored?.correlation?.points ?? empty,
    densityMetric: density,
    correlateMetricX: x,
    correlateMetricY: y,
    correlateVisStyle: clusters ? 'clusters' : style,
    correlateClusterVariable: clusterVariable,
    clusterMap: clusters,
    clusterFdr: fdr,
    panelOpen: false,
    boundarySurface: !!input,
  })
  const columns = pattern.exportColumns
  const result = useMemo(() => {
    if (!scored || !input || !columns) return scored
    const ids = new Map(input.model.rows.map(({ region }) => [region.id.split(':').at(-1), region.id]))
    const places = scored.places.map((p) => {
      const lab = p.facts!.lab!
      const entry = columns.values.get(ids.get(lab.id) ?? '')
      const classification = entry?.cluster ?? 'none'
      const cluster = {
        variable: columns.variableLabel,
        classification,
        localI: entry?.localI ?? null,
        p: entry?.p ?? null,
        fdr,
      }
      const line = [
        'PGMaps-derived local Moran',
        CLUSTER_LABELS[classification],
        entry?.localI == null ? undefined : 'I = ' + entry.localI.toFixed(3),
        entry?.p == null ? undefined : formatPermutationP(entry.p, DEFAULT_PERMUTATIONS),
      ]
        .filter(Boolean)
        .join(' · ')
      return {
        ...p,
        color: CLUSTER_COLORS[classification],
        detail: [line, ...p.detail],
        facts: { ...p.facts, lab: { ...lab, cluster } },
      }
    })
    return { ...scored, places }
  }, [scored, input, columns, fdr])
  if (!input || !result || !model) return
  return {
    input,
    model,
    selection,
    result,
    pattern,
    unsupported: !!requested && !shared && !draft,
    change(patch: Partial<LabSelection>) {
      write((old) => ({
        ...old,
        [key]: {
          link: requested,
          selection: { ...(old[key]?.link === requested ? (old[key]?.selection ?? selection) : selection), ...patch },
        },
      }))
    },
    link: (url: string) => labWebLink(url, input, selection, model),
    linkDetails: labLinkDetails(input, selection),
  }
}
