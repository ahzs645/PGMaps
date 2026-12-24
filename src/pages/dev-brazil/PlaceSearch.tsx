/** Search over assets, municipalities, plants, data centres and substations, accents and case aside. */
import { useMemo, useState } from 'react'
import {
  SearchComboboxInput,
  SearchResultContent,
  SearchResultList,
  useSearchCombobox,
} from '@/components/ui/search-combobox'
import { MapSwatch } from '@/components/ui/map-panels'
import { useLanguage } from '../dev-trace/language'
import { FUELS, searchEntries, searchNames, SECTORS } from './model'
import type { SearchPick } from './selection'
import type { useSnapshot } from './useSnapshot'

const EACH = 5
export function PlaceSearch({
  data,
  onOpen,
  onPick,
}: {
  data: ReturnType<typeof useSnapshot>
  /** The box was focused: load the names only the search needs. */
  onOpen: () => void
  onPick: (pick: SearchPick) => void
}) {
  const { t, num } = useLanguage()
  const [text, setText] = useState('')
  const { assets, towns, plants, dataCentres, substations } = data
  const groups = useMemo(
    () =>
      (
        [
          ['asset', assets],
          ['town', towns],
          ['plant', plants],
          ['dataCentre', dataCentres],
          ['substation', substations],
        ] as const
      ).map(([type, list]) => ({ type, entries: searchEntries<{ name: string }>(list ?? []) })),
    [assets, towns, plants, dataCentres, substations],
  )
  const results = useMemo(
    () =>
      groups.flatMap(({ type, entries }) =>
        searchNames(entries, text, EACH).map(
          ({ item }) => ({ type, id: -1, item, at: (item as unknown as SearchPick['item']).at }) as SearchPick,
        ),
      ),
    [groups, text],
  )
  const combobox = useSearchCombobox({
    items: results,
    resetKey: text,
    activateOnHover: true,
    expanded: text.trim().length > 1,
    onPick: (pick) => {
      setText('')
      const list = { asset: assets, town: towns, plant: plants, dataCentre: dataCentres, substation: substations }[
        pick.type
      ]
      onPick({ ...pick, id: (list as unknown[]).indexOf(pick.item) } as SearchPick)
    },
  })
  const heading = {
    asset: t('Large assets', 'Grandes ativos'),
    town: t('Municipalities', 'Municípios'),
    plant: t('Power plants', 'Usinas'),
    dataCentre: 'Data centers',
    substation: t('Substations', 'Subestações'),
  }
  const detail = (pick: SearchPick) => {
    switch (pick.type) {
      case 'asset':
        return pick.item.place ?? t(...SECTORS[pick.item.sector].label)
      case 'town':
        return pick.item.uf
      case 'plant':
        return `${num(pick.item.mw)} MW, ${pick.item.town ?? pick.item.uf}`
      case 'dataCentre':
        return pick.item.owner
      case 'substation':
        return [pick.item.kv && `${num(pick.item.kv)} kV`, pick.item.town, pick.item.uf].filter(Boolean).join(', ')
    }
  }
  const color = (pick: SearchPick) =>
    pick.type === 'asset' ? SECTORS[pick.item.sector].color : pick.type === 'plant' ? FUELS[pick.item.fuel].color : null
  const label = t('Search plants, substations and cities', 'Buscar usina, subestação ou cidade')
  return (
    <div>
      <SearchComboboxInput
        combobox={combobox}
        icon
        value={text}
        onFocus={onOpen}
        onChange={(event) => setText(event.target.value)}
        onClear={() => setText('')}
        placeholder={label}
        aria-label={label}
      />
      {text.trim().length > 1 && (
        <SearchResultList
          combobox={combobox}
          aria-label={label}
          className="mt-2 max-h-80 overflow-y-auto rounded-md border bg-popover p-1"
          groupHeadingClassName="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground"
          getGroup={(pick) => heading[pick.type]}
          getKey={(pick, index) => `${pick.type}-${index}`}
          optionClassName={({ active }) =>
            `flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 touch:min-h-11 ${active ? 'bg-accent' : ''}`
          }
          renderOption={(pick) => {
            const swatch = color(pick)
            return (
              <SearchResultContent
                icon={swatch && <MapSwatch color={swatch} shape="dot" />}
                title={pick.item.name}
                detail={detail(pick)}
              />
            )
          }}
          empty={
            <p className="p-2 text-sm text-muted-foreground">
              {towns && substations
                ? t('Nothing by that name.', 'Nada com esse nome.')
                : t('Loading names…', 'Carregando nomes…')}
            </p>
          }
        />
      )}
    </div>
  )
}
