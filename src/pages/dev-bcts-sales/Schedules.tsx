import { useState } from 'react'
import { ExternalLink, FileText } from 'lucide-react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { dashboardUrl, layers } from './data'

const directory =
  'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/timber-sale-licence/'
const schedules = [
  ['Babine', 'babine_sales_schedule'],
  ['Cariboo – Chilcotin', 'cariboo_chilcotin_sales_schedule'],
  ['Chinook', 'tch_sales_schedule'],
  ['Kamloops', 'kamloops_sales_schedule'],
  ['Kootenay', 'tko_sales_schedule'],
  ['Okanagan – Columbia', 'toc_sales_schedule'],
  ['Peace – Liard', 'tpl_sales_schedule'],
  ['Prince George', 'tpg_sales_schedule'],
  ['Seaward / tlasta', 'tst_seaward_sales_schedule'],
  ['Skeena', 'tsk_sales_schedule'],
  ['Strait of Georgia', 'tsg-sales-schedule'],
  ['Stuart – Nechako', 'tsn_sales_schedule'],
]
const links = [
  ['Search TSL bid results', 'https://www.for.gov.bc.ca/mof/wapr/bcts02/'],
  ['Business area contacts', 'https://www2.gov.bc.ca/gov/content/industry/forestry/bc-timber-sales/contact'],
  ['Forest Operations Map', 'https://fom.nrs.gov.bc.ca/public/projects'],
  ['Original BCTS dashboard', dashboardUrl],
  ['BCGW sales layer', layers.blocks],
  [
    'Business areas · Forest Tenures Branch',
    'https://catalogue.data.gov.bc.ca/dataset/e5dd2faf-bbfc-4ed6-877f-6be0e873941e',
  ],
  ['Operating areas · BCTS', 'https://catalogue.data.gov.bc.ca/dataset/5bcd6d3d-4dae-4c82-a7e8-a9a50dc5c674'],
  ['Sales schedule · BCTS', 'https://catalogue.data.gov.bc.ca/dataset/307fbe58-79ea-466e-a994-347dfd2e83aa'],
]

export function Schedules({ container }: { container: HTMLElement | null }) {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      portalContainer={container}
      open={open}
      onOpenChange={setOpen}
      title="BC Timber Sales"
      subtitle="Ministry of Forests · Provincial sales schedule"
      size="md"
      trigger={
        <Button variant="outline" size="sm" className="h-8 gap-1.5">
          <FileText className="size-4" />
          Schedules & info
        </Button>
      }
    >
      <div className="space-y-4 text-sm">
        <p>
          BC Timber Sales (BCTS) updates its four-quarter auction schedule in the BC Geographic Warehouse (BCGW) at the
          start of each fiscal quarter. Use the Forest Operations Map for First Nations and third-party engagement.
        </p>
        <p>
          Business areas are administrative regions. Select one to narrow the operating areas managed by that office.
          Choose an operating area to zoom to its extent. The list and charts include blocks intersecting the map view,
          which may include neighbouring areas. Select a bar to narrow the map and list to one fiscal quarter.
        </p>
        <div>
          <h3 className="font-semibold">Schedules by business area (PDF)</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            If the PDF and map differ, contact the business area office for clarification.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {schedules.map(([name, path]) => (
            <Button key={path} asChild size="sm" variant="outline" className="justify-start gap-2">
              <a href={directory + path + '.pdf'} target="_blank" rel="noopener noreferrer">
                <FileText className="size-4 text-muted-foreground" />
                {name}
              </a>
            </Button>
          ))}
        </div>
        <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
          {links.map(([name, href]) => (
            <a
              key={href}
              href={href}
              className="inline-flex items-center gap-1 underline underline-offset-4"
              target="_blank"
              rel="noopener noreferrer"
            >
              {name}
              <ExternalLink className="size-3.5" />
            </a>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Data © Province of British Columbia. PGMaps reads the public schedule on load and on refresh. Business and
          operating area outlines are generalized for display.
        </p>
      </div>
    </DialogShell>
  )
}
