import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Effect from 'effect/Effect'
import { useCallback, useMemo } from 'react'
import { lastRead } from '@/lib/state/results'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { regionCollator, type BoundaryFacet } from '@/lib/studyArea'
import {
  NO_FILTERS,
  searchAttemptAtom,
  searchConnectionAtom,
  searchFacetsAtom,
  searchPageAtom,
  searchStateAtom,
  searchTargets,
  type BoundarySearchOptions,
} from './state/search'

/** The distinct values of one field, by name. */
function choices<T extends string>(facets: BoundaryFacet[], read: (facet: BoundaryFacet) => [T, string]) {
  return [...new Map(facets.map(read))]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => regionCollator.compare(a.label, b.label))
}

/** The search over every published boundary, in its worker (`state/search.ts`). It opens on the first use. */
export function useBoundarySearch() {
  const registry = useToolRegistry()
  const { query, options, page } = useAtomValue(searchStateAtom)
  const setState = useAtomSet(searchStateAtom)
  const requested = useAtomValue(searchAttemptAtom) > 0
  const setAttempt = useAtomSet(searchAttemptAtom)
  const catalogue = lastRead(useAtomValue(searchFacetsAtom))
  const found = lastRead(useAtomValue(searchPageAtom))
  // The last page stays while the next is found, so a list does not blink between two keys.
  const result = query.trim().length < 2 ? null : (found.data ?? null)

  const facets = useMemo(() => catalogue.data ?? [], [catalogue.data])
  const groups = useMemo(() => choices(facets, (facet) => [facet.group, facet.group]), [facets])
  const sources = useMemo(
    () =>
      choices(
        facets.filter((facet) => !options.group || facet.group === options.group),
        (facet) => [facet.source, facet.sourceLabel],
      ),
    [facets, options.group],
  )
  const levels = useMemo(
    () =>
      choices(
        facets.filter(
          (facet) =>
            (!options.group || facet.group === options.group) && (!options.source || facet.source === options.source),
        ),
        (facet) => [facet.level, facet.levelLabel],
      ),
    [facets, options.group, options.source],
  )

  const request = useCallback(() => setAttempt((attempt) => Math.max(1, attempt)), [setAttempt])
  const setQuery = useCallback(
    (text: string) => {
      request()
      setState((current) => ({ ...current, query: text, page: 0 }))
    },
    [request, setState],
  )
  /** Narrowing one choice clears the ones below it, which may no longer exist. */
  const setOption = useCallback(
    (change: Partial<BoundarySearchOptions>) =>
      setState((current) => ({
        ...current,
        page: 0,
        options: {
          ...current.options,
          ...('group' in change ? { source: '' as const, level: '' as const } : null),
          ...('source' in change ? { level: '' as const } : null),
          ...change,
        },
      })),
    [setState],
  )

  const error = catalogue.error || found.error || null
  return {
    query,
    setQuery,
    options,
    setOption,
    clearOptions: useCallback(() => setState((current) => ({ ...current, options: NO_FILTERS, page: 0 })), [setState]),
    filterCount: [options.match !== 'contains', options.group, options.source, options.level].filter(Boolean).length,
    groups,
    sources,
    levels,
    /** The page of matches shown, with how many there are in all. */
    result,
    /** The answer is to an earlier key or page: the new one is on its way. */
    searching: found.loading,
    /** The page asked for, so pressing Next twice goes two pages on. */
    page: result ? Math.min(page, result.pageCount - 1) : 0,
    setPage: useCallback((next: number) => setState((current) => ({ ...current, page: next })), [setState]),
    /** Every match, not only the page shown. */
    findAll: useCallback(
      () => Effect.runPromise(searchTargets(registry.get(searchConnectionAtom), registry.get(searchStateAtom))),
      [registry],
    ),
    state: !requested
      ? ('idle' as const)
      : error
        ? ('error' as const)
        : catalogue.loading
          ? ('loading' as const)
          : ('ready' as const),
    error,
    request,
    retry: useCallback(() => setAttempt((attempt) => attempt + 1), [setAttempt]),
  }
}

export type BoundarySearch = ReturnType<typeof useBoundarySearch>
