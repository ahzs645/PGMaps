import { useState } from 'react'
import type { Database } from 'sql.js'
import { BookOpen, Download } from 'lucide-react'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { ExternalLink } from '@/components/ui/text-button'
import { citySource } from './data'

const item = 'https://www.arcgis.com/home/item.html?id='
const province = 'https://www.th.gov.bc.ca/trafficData/'
const cityFiles = 'https://www.princegeorge.ca/sites/default/files/'
const saanich = 'https://www.saanich.ca/EN/main/community/getting-around/roads-traffic/'
const sources = [
  [
    'Prince George and B.C.',
    [
      [
        'B.C. Traffic Data Map',
        'https://twm.th.gov.bc.ca/?c=tdp&lon=-122.75&lat=53.91&z=12&sb=1',
        'Highway segments, monitoring sites, historical counts and turning surveys.',
      ],
      [
        'Hwy 97 in Prince George',
        'https://tradas.th.gov.bc.ca/tradas.asp?loc=P-42-1NS',
        'Hourly counts, speed and vehicle length distributions. Choose Annual by Day of Week for typical hourly patterns.',
      ],
      [
        'Hwy 97 near Bear Lake',
        'https://tradas.th.gov.bc.ca/tradas.asp?loc=42-035NS',
        'Example of archived station reports north of Prince George.',
      ],
      ['Traffic Data Program', province + 'index.html', 'Provincial collection program and report access.'],
      [
        'City of Prince George',
        citySource,
        'Municipal count locations, street names and IDs. No volume or count date in this layer.',
      ],
      [
        'City intersection surveys',
        cityFiles + '2023-02/Prince%20George%20Golf%20and%20Curling%20Club%20Land%20Traffic%20Study.pdf#page=103',
        '2008 vehicle turns and pedestrian counts at 11 intersections, in 15-minute intervals (PDF, 16 MB).',
      ],
      [
        'Downtown study',
        cityFiles + '2023-01/dtn_trans_report.pdf#page=46',
        'Historical peak-hour traffic, pedestrian counts and heavy vehicles. Daily road volumes are estimates (PDF, 8 MB).',
      ],
      [
        'Downtown pedestrian maps',
        cityFiles + '2023-01/dtn_trans_report.pdf#page=109',
        'Afternoon and midday counts from mixed dates. See downtown_pedestrians in the database.',
      ],
      [
        'City network study',
        cityFiles + '2023-01/Transportation_Network_Planning_Study_Final_Report_2009-11-03.pdf#page=8',
        'The 2009 study used 91 intersection counts to check a model. Its 2026 traffic figures are forecasts (PDF, 6 MB).',
      ],
      [
        'Report manual',
        province + 'documents/TrafficReportsUserDocumentation_2019May16.pdf',
        'Definitions, vehicle classes, speeds, hourly volumes and report formats (PDF).',
      ],
      [
        'Legacy traffic data',
        province + 'legacy.html',
        'Annual statistics, regional books and older traffic records back to 1951.',
      ],
      [
        'Northern B.C.',
        province + 'legacy/traffic_volumes/North_Region_1995-2005.pdf',
        'Northern traffic statistics for 1995–2005 (PDF).',
      ],
      [
        'B.C. Data Catalogue',
        'https://catalogue.data.gov.bc.ca/dataset/annual-traffic-volumes-2004-2010',
        'Annual traffic volumes for 2004–2010.',
      ],
    ],
  ],
  [
    'Other local sources',
    [
      [
        'Abbotsford',
        'https://opendata-abbotsford.hub.arcgis.com/datasets/af6713baa964457c89b7e0edb569fe02',
        'Intersection count archive, 1989–2017.',
      ],
      [
        'Capital Regional District',
        'https://www.crd.ca/government-administration/data-documents/traffic-counts',
        'Regional traffic count stations and reports.',
      ],
      ['Kamloops', item + '3cf047db697245d7a34222ede3f12d0c', 'Average daily traffic and AM and PM peak hours.'],
      [
        'Vancouver intersections',
        'https://opendata.vancouver.ca/explore/dataset/intersection-traffic-movement-counts/',
        'Movements through intersections.',
      ],
      ['Vancouver stations', item + '59d74101d87943648d11f808706ba1e2', 'Permanent vehicle counts.'],
      [
        'Vancouver streets',
        'https://opendata.vancouver.ca/explore/dataset/directional-traffic-count-locations/',
        'Directional traffic count locations.',
      ],
      [
        'White Rock',
        item + 'fa3b3ea4dddf4dfc96aa802b75d2427c',
        'Sensor locations, daily totals, lanes and peak hours.',
      ],
      ['Maple Ridge', item + 'bf2ca6d1a9224c0ab27b13cbf6f91622', 'Counter location and station number.'],
      ['Victoria', item + '060ef2302b0a43998ae4c096150b429b', '24-hour counts with direction and year.'],
      ['Esquimalt', item + '1b90c1c5a4a1466b983d854a8c9c2470', 'Average traffic count map.'],
      ['Saanich streets', saanich + 'pneumatic-tube-counts.html', 'Pneumatic tube counts.'],
      ['Saanich intersections', saanich + 'intersection-counts.html', 'Intersection counts.'],
    ],
  ],
  [
    'Related data',
    [
      [
        'Cascade Gateway',
        'https://www.borderdatawarehouse.com/',
        'Vehicle volumes and wait times at four B.C.–Washington crossings, by calendar date and time series.',
      ],
      [
        'Prince George road disruptions',
        'https://www.princegeorge.ca/city-services/roads-transportation/traffic-disruptions',
        'Local road work and closures.',
      ],
      ['DriveBC', 'https://www.drivebc.ca/', 'Highway conditions, events and cameras.'],
      ['Open511', 'https://api.open511.gov.bc.ca/events', 'DriveBC event data in JSON.'],
      [
        'ICBC North Central',
        'https://public.tableau.com/app/profile/icbc/viz/NorthCentralCrashes/NCDashboard',
        'Prince George crash counts by location and year.',
      ],
      [
        'Wildlife reports',
        'https://www2.gov.bc.ca/gov/content/transportation/transportation-infrastructure/engineering-standards-guidelines/environmental-management/wildlife-management/wildlife-accident-reporting-system',
        'B.C. Wildlife Accident Reporting System (WARS).',
      ],
      [
        'Kelowna',
        'https://www.kelowna.ca/roads-transportation/active-transportation/pedestrian-bicycle-counter-data',
        'Pedestrian and bicycle counters.',
      ],
    ],
  ],
] as const

function databaseFile(db: Database) {
  return new Blob([db.export() as Uint8Array<ArrayBuffer>], { type: 'application/vnd.sqlite3' })
}
function downloadDatabase(db: Database) {
  const file = databaseFile(db)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'pgmaps-traffic.sqlite'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function TrafficSources({ db }: { db: Database }) {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      title="Traffic data sources"
      size="md"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="outline" size="sm">
          <BookOpen className="size-4" />
          Sources
        </Button>
      }
    >
      <div className="space-y-5 p-4 text-sm">
        <section className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <h2 className="font-semibold">Traffic database</h2>
          <p>
            Download the SQLite file used by all six views. See survey_reviews for checks on 204 irregular archives and
            six scans. The reviewed_counts and detector_readings views include measurements that do not fit the map,
            such as lane queues and bridge crossings.
          </p>
          <Button size="sm" onClick={() => downloadDatabase(db)}>
            <Download className="size-4" />
            Download SQLite
          </Button>{' '}
          <SaveAsButton
            size="sm"
            variant="outline"
            suggestedName="pgmaps-traffic.sqlite"
            fileType={{ mime: 'application/vnd.sqlite3', extension: 'sqlite', description: 'Traffic database' }}
            content={() => databaseFile(db)}
          />
        </section>
        <p>
          Rush hour and speed and length profiles come from the permanent Hwy 97 counter. The intersection and truck
          surveys are historical observations from separate dates. The survey notes identify counts recovered from 41
          encrypted workbooks and explain corrections to printed totals. Only verified periods are displayed. Walking
          counts describe crossings and cycling counts describe movements. The same person can appear more than once.
        </p>
        <p>
          For road safety, each mapped report is associated with the closest of 13 road sections within 75 m. A match
          can include a nearby intersection or parallel street. ICBC counts and wildlife reports can overlap.
        </p>
        <p>
          Prince George covers 13 highway segments that cross the area and point records within 53.75–54.08° N and
          123.03–122.47° W. This includes roads outside city limits.
        </p>
        <p>
          Annual average daily traffic (AADT) estimates vehicles per day across the year. Summer (SADT) covers July and
          August. These are historical observations. The same trip may cross several counters.
        </p>
        <p>
          Local figures come from the 2025 ten-year segment reports, with older last values from the segment pages where
          those tables are empty. Map labels mark road sections. Switch to monitoring stations for exact site locations.
        </p>
        <p>
          Province-wide highway lines use the Ministry’s undated map values, which can differ from the reports. Grey
          lines link to reports without a map value. Historical counts use the 1994–2003 reports and the last known
          annual figure for sites that ended in 1993. The City layer uses the PGMaps snapshot.
        </p>
        {sources.map(([heading, links]) => (
          <section key={heading}>
            <h2 className="mb-1 font-semibold">{heading}</h2>
            <div className="divide-y">
              {links.map(([title, url, description]) => (
                <div key={title} className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr]">
                  <ExternalLink href={url} className="self-start text-sm">
                    {title}
                  </ExternalLink>
                  <span className="text-muted-foreground">{description}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </DialogShell>
  )
}
