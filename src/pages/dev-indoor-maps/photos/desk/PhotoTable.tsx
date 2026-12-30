/** The photos of a list as a table: what it is searched and sorted to is what the workplace goes through. */
import { useEffect, useMemo, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { fixLine, fixStateLine } from '../fixes'
import { levelName, stateOf, states, type LibraryPhoto } from '../library'

export function PhotoTable({
  photos,
  label,
  urls,
  open,
  answered,
  loading,
  titleBar,
  onOpen,
  onShown,
}: {
  photos: readonly LibraryPhoto[]
  /** The list's name. */
  label: string
  /** Each photo's small picture. */
  urls: ReadonlyMap<string, string>
  /** The photo that is open. */
  open?: string
  /** Those that were answered since the list was opened, and are only still here to be looked at again. */
  answered: ReadonlySet<string>
  loading: boolean
  /** The panel's own buttons, at the end of the table's bar. */
  titleBar: ReactNode
  onOpen: (id: string) => void
  /** The photos as the table has them, searched and sorted. None once the table is closed. */
  onShown: (photos?: readonly LibraryPhoto[]) => void
}) {
  const columns = useMemo(
    () => [
      {
        id: 'picture',
        header: 'Photo',
        width: 118,
        getValue: ({ id }: LibraryPhoto) => (
          <span className="flex items-center gap-2">
            {urls.has(id) && <img src={urls.get(id)} alt="" loading="lazy" className="h-7 w-10 rounded object-cover" />}
            {answered.has(id) && <Check className="size-4 shrink-0" role="img" aria-label="Done now" />}
          </span>
        ),
        getSearchValue: () => '',
        getExportValue: ({ id }: LibraryPhoto) => id,
        exportHeader: 'Id',
      },
      textColumn<LibraryPhoto>('name', 'What it shows', ({ title, name }) => title ?? name, { width: 220 }),
      textColumn<LibraryPhoto>('state', 'Place', (photo) => states[stateOf(photo)], { width: 150 }),
      textColumn<LibraryPhoto>('level', 'Floor', ({ level }) => level && levelName(level), { width: 130 }),
      textColumn<LibraryPhoto>('building', 'Building', ({ building }) => building, { width: 110 }),
      textColumn<LibraryPhoto>('taken', 'Taken', ({ taken }) => taken, {
        width: 120,
        getSortValue: ({ time, taken }) => time ?? taken ?? null,
      }),
      textColumn<LibraryPhoto>('set', 'Collection', ({ set }) => set, { width: 170 }),
      textColumn<LibraryPhoto>('fix', 'Correction', ({ fix }) => fix && fixStateLine(fix), { width: 170 }),
      textColumn<LibraryPhoto>('asked', 'Last comment', ({ fix }) => fix && fixLine(fix), { width: 260 }),
      textColumn<LibraryPhoto>('file', 'File', ({ name }) => name, { width: 200, defaultHidden: true }),
      textColumn<LibraryPhoto>('credit', 'Credit', ({ credit }) => credit, { width: 200, defaultHidden: true }),
    ],
    [urls, answered],
  )
  const sources = useMemo(
    () => [
      defineTableSource<LibraryPhoto>({
        id: 'photos',
        label,
        rows: photos as LibraryPhoto[],
        columns,
        getRowId: ({ id }) => id,
        exportFileName: 'campus-photos',
        status: loading ? 'loading' : 'ready',
        emptyMessage: 'No photos on this list',
        word: { thumbnail: ({ id }) => urls.get(id) },
      }),
    ],
    [photos, label, columns, urls, loading],
  )
  const state = useMapTableState({ url: false })
  const table = useMapTable({
    sources,
    state: { ...state, activeId: 'photos' },
    selectedRowId: open ?? null,
    onSelectRow: ({ id }: LibraryPhoto) => onOpen(id),
    onShownRows: onShown,
    flyOnSelect: false,
    fill: true,
    titleBar,
  })
  useEffect(() => () => onShown(undefined), [onShown])
  return table.layout.bottomPane
}
