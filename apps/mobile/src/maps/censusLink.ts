import { readCensusLink } from '@/lib/mapApps/mapLinks'
import type { AreaLevel } from '@/lib/mapApps/boundaries'
import type { ColourChoice } from '@/lib/mapApps/colours'
import type { CensusCatalog, CensusCategoryData } from '@/maps/census/types'
import { CENSUS_CATALOG_URL, categoryPath, getVariableValues } from '@/maps/census/variables'
import type { Reader } from './source'

/** The census variable a link names. Undefined when it names none, null when it is not published. */
export async function linkedCensus(
  r: Pick<Reader, 'json'>,
  params: URLSearchParams,
  level?: AreaLevel,
): Promise<ColourChoice | null | undefined> {
  const { category: categoryId, variable: vector } = readCensusLink(params)
  if (!categoryId || !vector) return
  const catalogue = await r.json<CensusCatalog>(CENSUS_CATALOG_URL)
  const category = catalogue.categories.find((c) => c.id === categoryId)
  const variable = category?.variables.find((v) => v.id === vector)
  const published = catalogue.levels.find((name) => name === level)
  if (!category || !variable || !published || !level) return null
  const values = getVariableValues(await r.json<CensusCategoryData>(categoryPath(level, category.id)), vector)
  if (!values.size) return null
  return {
    kind: 'variable',
    level,
    category: category.id,
    vector,
    label: [category.name, variable.label, variable.type].filter(Boolean).join(' · '),
    values,
  }
}
