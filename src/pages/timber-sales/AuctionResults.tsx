import { useState } from 'react'
import { Gavel } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { formatCurrency } from '@/lib/format'
import { readAuction, type Auction } from './auction'
import { quantity, resultUrl, saleDate } from './data'

export function AuctionResults({
  id,
  scheduled,
  auction,
  onPin,
}: {
  id: string
  scheduled?: string
  auction?: Auction
  onPin: (result?: Auction) => void
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const url = resultUrl(id)
  const rate = (n: number) => formatCurrency(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '/m³'
  return (
    <>
      <DialogShell
        size="md"
        title={`Auction result · ${id}`}
        eyebrow="Province of British Columbia"
        subtitle="Timber Sale Status covers auctions after April 1, 2003. A missing record does not tell you the outcome."
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button size="sm" className="w-full">
            <Gavel />
            View auction result
          </Button>
        }
        footer={<ExternalLink href={url}>Open the provincial result for {id}</ExternalLink>}
      >
        {open && (
          <>
            <iframe
              title={`B.C. Timber Sale Status for ${id}`}
              src={url}
              sandbox=""
              referrerPolicy="no-referrer"
              className="h-[min(52dvh,27rem)] w-full rounded-md border bg-white [color-scheme:light]"
            />
            <CollapsibleSection label="Pin a copy to this licence" contentClassName="space-y-3">
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  try {
                    onPin(readAuction(String(new FormData(event.currentTarget).get('report')), id))
                    setError('')
                    setOpen(false)
                  } catch (err) {
                    setError((err as Error).message)
                  }
                }}
              >
                <FormField
                  label="Copied result text"
                  description="Select and copy the report above, including the heading. The summary stays in this tab until you leave the tool or reload."
                  error={error || undefined}
                >
                  <textarea
                    name="report"
                    maxLength={12000}
                    rows={4}
                    required
                    className="w-full rounded-md border bg-background p-2 text-sm"
                    onChange={() => setError('')}
                  />
                </FormField>
                <Button size="sm" type="submit">
                  Pin auction summary
                </Button>
              </form>
            </CollapsibleSection>
          </>
        )}
      </DialogShell>
      {auction && (
        <SidebarSection
          title="Copied auction result"
          className="mt-3 rounded-md border bg-muted/30 p-3"
          actions={<TextButton onClick={() => onPin()}>Remove</TextButton>}
        >
          {scheduled && auction.date !== scheduled && (
            <InlineAlert tone="warning" className="mb-2">
              This auction date differs from the schedule. The licence may have been offered more than once.
            </InlineAlert>
          )}
          <KeyValueRows
            rows={[
              { label: 'Auction date', value: saleDate(auction.date) },
              { label: 'Reported status', value: auction.status },
              !!auction.winner && { label: 'Awarded to', value: auction.winner },
              { label: 'Auction volume', value: quantity(auction.volume, 'm³') },
              auction.upset != null && { label: 'Upset rate', value: rate(auction.upset) },
              auction.bonus != null && { label: 'Bonus bid', value: rate(auction.bonus) },
            ]}
          />
        </SidebarSection>
      )}
    </>
  )
}
