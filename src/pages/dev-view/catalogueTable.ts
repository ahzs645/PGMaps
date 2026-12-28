import { textColumn } from '@/components/map/tableColumns'
import type { WordTableOptions } from '@/lib/tableWord/layout'
import type { CatalogueFacets } from './catalogue'
import { isRaster, knownDate, type LibraryItem } from './libraryOrganization'

export function catalogueColumns(facets: CatalogueFacets) {
  const labels = new Map(
    [...facets.subjects, ...facets.regions, ...facets.eras].map((facet) => [facet.id, facet.label]),
  )
  const label = (id: string | undefined) => (id ? (labels.get(id) ?? id.replace(/[-_]+/g, ' ')) : null)
  return [
    textColumn<LibraryItem>('title', 'Title', (item) => item.title, { width: 300 }),
    textColumn<LibraryItem>('date', 'Date', (item) => item.dateLabel, { width: 120 }),
    textColumn<LibraryItem>('subject', 'Subject', (item) =>
      label(item.organization?.primarySubject || item.organization?.subjects[0]),
    ),
    textColumn<LibraryItem>('region', 'Region', (item) => label(item.organization?.region)),
    textColumn<LibraryItem>('era', 'Era', (item) => label(item.organization?.era)),
    textColumn<LibraryItem>('placement', 'Placement', (item) =>
      isRaster(item) ? (item.alignmentReview?.label ?? item.confidence) : item.statusNote,
    ),
    textColumn<LibraryItem>('source', 'Source document', (item) => item.organization?.sourceGroupTitle, {
      width: 240,
    }),
  ]
}

export function reviewSheet(title: string): WordTableOptions<LibraryItem> {
  return {
    title,
    thumbnail: (item) => item.thumbnail,
    rowsPerPage: 3,
    fields: [
      {
        id: 'title',
        heading: 'Source Title',
        width: 1.5,
        value: ({ title, organization }) =>
          (organization?.sourceGroupSize ?? 0) > 1 && organization?.pageLabel
            ? `${title}\n${organization.pageLabel}`
            : title,
      },
      { id: 'date', heading: 'Source Date (where available)', width: 1.4, value: (item) => knownDate(item.dateLabel) },
      { id: 'subject', heading: 'Subject (estimated, provisional)', width: 1.35 },
    ],
    blankColumns: ['Select for presentation'],
  }
}
