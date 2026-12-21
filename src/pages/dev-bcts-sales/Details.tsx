import { useState } from 'react'
import { Link } from 'react-router-dom'
import { TIMBER_SALES_MAP } from '../forestryLinks'
import { PlanSaleBlock } from '../timber-sales/PlanSaleBlock'
import { Button } from '@/components/ui/button'
import { KeyValueRows } from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { blockName, date, number, periodKey, type Block, type Area } from './data'

export function Details({ item, onClose, onZoom }: { item: Block | Area; onClose: () => void; onZoom: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const p = item.properties
  const block = 'BLOCK_ID' in p
  const rows = block
    ? [
        ['Location', p.GEOGRAPHIC_LOCATION],
        ['Field team', p.FIELD_TEAM],
        ['Auction date', date(p.AUCTION_DATE)],
        ['Auction status', p.AUCTION_STATUS],
        ['Licence category', p.LICN_CATEGORY_ID],
        ['Certification', p.LINC_CERT_LEVEL_ID],
        ['Merchantable area (ha)', number(p.BLAL_MERCH_HA_AREA)],
        ['Piece size', number(p.PIECE_SIZE)],
        ['Silviculture system', p.SILVICULTURE_SYSTEM],
        ['Species mix', p.SPECIES_COMPOSITION],
        ['Yarding system', p.YARDING_SYSTEM],
      ]
    : [
        ['Office', p.TIMBER_SALES_OFFICE_NAME],
        ['Field team', p.FIELD_TEAM],
        ['Area (m²)', number(p.FEATURE_AREA_SQM)],
      ]
  return (
    <section
      aria-label={block ? 'Block details' : 'Operating area details'}
      className="absolute bottom-8 left-3 z-20 max-h-[calc(100%-5.5rem)] w-[min(20rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <MapPopupCard
        title={block ? blockName(p) : p.OPERATING_AREA_NAME}
        onClose={onClose}
        eyebrow={block ? `${p.DIVI_SHORT_CODE} · FY ${periodKey(p)} · ${number(p.BLOCK_VOLUME)} m³` : 'Operating area'}
        subtitle={block ? p.AUC_QUART_MONTH : p.BUSINESS_AREA_DIVISION_CODE}
        actions={
          <>
            {block && (
              <Button size="sm" variant="outline" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Less' : 'All details'}
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={onZoom}>
              Zoom to {block ? 'block' : 'area'}
            </Button>
          </>
        }
      >
        {block && p.LICENCE_ID && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="text-sm font-medium underline underline-offset-2"
              to={TIMBER_SALES_MAP + '?' + new URLSearchParams({ licence: p.LICENCE_ID, block: p.BLOCK_ID })}
            >
              Licence and auction results
            </Link>
            <PlanSaleBlock licence={p.LICENCE_ID} block={p.BLOCK_ID} geometry={item.geometry} />
          </div>
        )}
        <KeyValueRows
          variant="grid"
          rows={(block && !expanded ? rows.slice(0, 2) : rows).map(([label, value]) => ({
            label,
            value: value || '—',
          }))}
        />
      </MapPopupCard>
    </section>
  )
}
