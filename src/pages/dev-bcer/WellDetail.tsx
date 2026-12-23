import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { PrintSheet } from '@/components/ui/print-sheet'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { TabBar } from '@/components/ui/tab-bar'
import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold } from '@/hooks/useSizeFold'
import { loadWellDetail, useBcerResource } from '@/lib/bcer/load'
import type { BcerGasUnit, BcerWell, BcerWellDetail } from '@/lib/bcer/types'
import type { BcerNav } from './nav'
import { RECORD_COLUMNS_FOLD, RECORD_SECTIONS, type RecordSection } from './recordWorkspace'
import { overviewViews } from './wellRecord/overviewViews'
import { peerFigures, peerViews } from './wellRecord/peerViews'
import { productionViews } from './wellRecord/productionViews'
import { RecordHeader } from './wellRecord/RecordHeader'
import { RecordPanes, RecordPrint } from './wellRecord/RecordPanes'
import { gasViews, sourceViews } from './wellRecord/sourceViews'

/** One well's record: its header and section tabs, then the section's panes, filling the pane it is put in. */
export function WellDetail({
  waNum,
  wells,
  unit,
  onUnitChange,
  nav,
  dataCurrentTo,
  onClose,
}: {
  waNum: number
  wells: readonly BcerWell[]
  unit: BcerGasUnit
  onUnitChange: (unit: BcerGasUnit) => void
  nav: BcerNav
  dataCurrentTo?: string
  /** Adds a Close details button to the record's header. */
  onClose?: () => void
}) {
  const detail = useBcerResource(`well-${waNum}`, () => loadWellDetail(waNum))
  const [section, setSection] = useState<RecordSection>('overview')
  const frame = useRef<HTMLElement>(null)
  const { width } = useElementSize(frame)
  const narrow = useSizeFold(width, RECORD_COLUMNS_FOLD)
  const summary = useMemo(() => wells.find((well) => well.waNum === waNum), [waNum, wells])
  const header = { waNum, summary, detail: detail.data, nav, unit, onUnitChange, dataCurrentTo }

  return (
    <article ref={frame} aria-label={`Well ${waNum}`} className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <RecordHeader {...header} narrow={narrow} onClose={onClose}>
        {detail.data && (
          <TabBar
            value={section}
            options={RECORD_SECTIONS}
            onChange={setSection}
            label="Well detail sections"
            idPrefix="bcer-well"
            variant="underline"
            className="-mb-1.5 mt-1 flex-wrap gap-0 border-b-0 border-t [&_[role=tab]]:px-1.5"
          />
        )}
      </RecordHeader>
      {detail.loading ? (
        <ListState loading />
      ) : detail.error ? (
        <InlineAlert tone="error" title="Could not load this well">
          {detail.error}
          <Button variant="outline" size="sm" className="ml-2" onClick={detail.retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : !detail.data ? (
        <EmptyHint>WA {waNum} has no detail record in the BCER export.</EmptyHint>
      ) : (
        <RecordBody well={detail.data} wells={wells} section={section} unit={unit} nav={nav} narrow={narrow}>
          <RecordHeader {...header} narrow={false} printed />
        </RecordBody>
      )}
    </article>
  )
}

function RecordBody({
  well,
  wells,
  section,
  unit,
  nav,
  narrow,
  children,
}: {
  well: BcerWellDetail
  wells: readonly BcerWell[]
  section: RecordSection
  unit: BcerGasUnit
  nav: BcerNav
  narrow: boolean
  /** The header printed above the section. */
  children: React.ReactNode
}) {
  // Ranks the well against the whole index, so only for the section that shows it.
  const peers = useMemo(() => (section === 'analytics' ? peerFigures(well, wells) : null), [section, well, wells])
  const views = useMemo(() => {
    switch (section) {
      case 'overview':
        return overviewViews(well, unit)
      case 'production':
        return productionViews(well, unit)
      case 'analytics':
        return peerViews(well, peers!, nav)
      case 'gas':
        return gasViews(well)
      default:
        return sourceViews(section, well)
    }
  }, [nav, peers, section, unit, well])
  const title = RECORD_SECTIONS.find((item) => item.value === section)!.label
  return (
    <div
      role="tabpanel"
      id={`bcer-well-panel-${section}`}
      aria-labelledby={`bcer-well-tab-${section}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <RecordPanes key={section} section={section} views={views} narrow={narrow} />
      <PrintSheet>
        {() => (
          <>
            {children}
            <h3 className="mt-3 text-sm font-semibold">{title}</h3>
            <RecordPrint views={views} />
          </>
        )}
      </PrintSheet>
    </div>
  )
}
