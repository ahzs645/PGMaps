import { DialogShell } from '@/components/ui/dialog-shell'
import { themes, type Theme } from './model'
import { service as fireStatus } from './fire/current'

const ca = 'https://open.canada.ca/data/en/dataset/'
const bc = 'https://catalogue.data.gov.bc.ca/dataset/'
const calls = 'https://www.bchydro.com/work-with-us/selling-clean-energy/'
const supply =
  'https://www.bchydro.com/content/dam/BCHydro/customer-portal/documents/corporate/independent-power-producers-calls-for-power/independent-power-producers/ipp-supply-list-in-'
const credits: Record<Theme, [string, string][]> = {
  mining: [
    ['Principal mineral areas and producing mines, 900A', ca + '000183ed-8864-42f0-ae43-c4313a860720'],
    ['Top 100 exploration projects', ca + 'b64179f3-ea0f-4abb-9cc5-85432fc958a0'],
    ['BC Geological Survey bedrock geology', bc + 'ef8476ed-b02d-4f5c-b778-0d44c9126144'],
  ],
  forests: [
    ['RESULTS openings', bc + '53a17fec-e9ad-4ac0-95e6-f5106a97e677'],
    ['BC Wildfire Service historical incidents', bc + 'e2dadc60-292f-4d98-b42b-56ca9e4fe694'],
    ['BC Wildfire Service historical perimeters', bc + '22c7cb44-1463-48f7-8e47-88857f207702'],
    ['BC Wildfire Service current season locations', bc + '2790e3f7-6395-4230-8545-04efb5a18800'],
    ['BC Wildfire Service current season perimeters', bc + 'cdfc2d7b-c046-4bf0-90ac-4897232619e1'],
    ['BC Wildfire Service status feed', fireStatus],
    ['Global Forest Change v1.13', 'https://glad.earthengine.app/view/global-forest-change'],
    [
      'Hansen source imagery and terms',
      'https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html',
    ],
    ['Hansen et al., Science 342, 850–853 (2013)', 'https://doi.org/10.1126/science.1244693'],
    ['Creative Commons Attribution 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
  ],
  energy: [
    ['Renewable plants ≥ 1 MW', ca + '490db619-ab58-4a2a-a245-2376ce1840de'],
    ['Power plants ≥ 100 MW', ca + '40fbe40c-01cd-49d3-8add-0d20ed64c90d'],
    ['Canadian Wind Turbine Database', ca + '79fdad93-9025-49ad-ba16-c26d718cc070'],
    ['BC Dams', bc + 'bd632217-35f9-4d01-8e57-a6dbc454f236'],
    ['BC Transmission Lines', bc + '384d551b-dee1-4df8-8148-b3fcf865096a'],
    ['Photovoltaic potential and solar resources', ca + '8b434ac7-aedb-4698-90df-ba77424a551f'],
    ['BC Hydro · in operation, 1 April 2026 (PDF)', supply + 'operation.pdf'],
    ['Freshwater Atlas · Stream Network', bc + '92344413-8035-4c08-b996-65a9b3f62fca'],
    ['BC Hydro · in development, 1 April 2026 (PDF)', supply + 'development.pdf'],
    ['2024 Call for Power · award list', calls + '2024-call-for-power/participants.html'],
    ['2024 call eligibility dates · question 14', calls + '2024-call-for-power/qas.html'],
    ['2025 Call for Power · awards issued 13 May 2026', calls + '2025-call-for-power/participants.html'],
    [
      '2025 call · BC Hydro filing, 7 August 2026, Table 5 (PDF)',
      'https://www.bchydro.com/content/dam/BCHydro/customer-portal/documents/corporate/regulatory-planning-documents/regulatory-filings/epa/2026-08-07-2025-call-for-power-epa-application.pdf',
    ],
    ['BC Address Geocoder · West Kelowna', 'https://geocoder.api.gov.bc.ca/'],
  ],
}
const common: [string, string][] = [
  ['BC land outline, NTS coastline polygons', bc + 'af9ceee9-6545-423e-b5f7-75872968704c'],
  ['Open Government Licence – Canada', 'https://open.canada.ca/en/open-government-licence-canada'],
  [
    'Open Government Licence – British Columbia',
    'https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61',
  ],
]
export function Sources({ theme, onClose }: { theme: Theme; onClose: () => void }) {
  return (
    <DialogShell
      title="How to read this map"
      subtitle={themes[theme].title + ' · British Columbia'}
      theme="dark"
      onClose={onClose}
    >
      <div className="space-y-4 px-5 pb-6 text-sm leading-relaxed">
        <p>
          Choose a topic and select a map feature or search the list. The table exports the visible categories. Layers
          adds independent reference maps. Turn on “What’s here?” to read them at a point.
        </p>
        {theme !== 'forests' && (
          <p>
            Tour visits the featured locations below the map. Use the arrows to pause at a stop or Escape to end the
            tour. With reduced motion enabled, the tour waits at the first stop until you choose Resume.
          </p>
        )}
        {theme === 'mining' && (
          <>
            <h3 className="font-semibold">Mining records</h3>
            <p>
              The 2025 NRCan 900A edition lists 25 significant producing mines and three smelters in BC. These are
              historical locations. Copper includes mines that also produced gold or silver. Check site status directly
              before relying on the record. The 23 BC exploration projects belong to Canada’s top 100 by off-site
              exploration and appraisal spending in 2025.
            </p>
            <p>
              The bedrock colours group BC Geological Survey units into five rock classes. The provincial compilation
              combines mapping at 1:50,000 to 1:250,000. The overview samples the centre of each Web Mercator cell,
              about 690–920 m across on the ground. Narrow units can disappear and boundaries can shift. Cells with no
              classified unit are transparent.
            </p>
            <p>
              Mine cards use the original polygons at the published mine points. Three of the 25 points fall in a
              different rock class from the nearby cell centre. The filters use the point class for mines and the cell
              class for the map. The table lists mine locations only. A bedrock unit cannot establish the extent of a
              deposit or permit. This map gives no excavation volumes, equipment positions or survey-derived change.
            </p>
          </>
        )}
        {theme === 'forests' && (
          <>
            <h3 className="font-semibold">Reading the history</h3>
            <p>
              Harvest uses the first denudation field in RESULTS when coded L for logging. Each opening contributes its
              gross area at completion. Repeated and overlapping openings count separately. Coverage is incomplete,
              particularly for early records, private forest and 2026.
            </p>
            <p>
              Reported 1:20,000 mapsheets locate the columns. The chart uses the whole province or the selected sheet.
              Of 296,583 qualifying records, 5,798 lacked a usable mapsheet and 10 others lacked area. We excluded 2,309
              first planting records with an earlier year or unknown treatment area.
            </p>
            <p>
              Planting colours use the share of counted openings with a qualifying first planting by the selected year.
              The chart shows the treatment area in the planting year. A missing record cannot establish whether trees
              returned. The BEC zone is the most frequent code over the full period. Age classes 8–9 use only area with
              previous age recorded and require 60% coverage.
            </p>
            <p>
              Wildfire has two independent historical registers. Incidents covers 1950–2025 and Perimeters covers
              1917–2025. Both start with records of at least 100 ha. Choose ≥10 ha to include fires of exactly 10 ha, or
              &gt;10 ha to exclude them. Each register applies the threshold to its own published areas and sums them by
              fire year, including overlap. A chart gap means no matching record.
            </p>
            <p>
              Pick a circle for the incident. Pick an outline to switch to its perimeter and year. Use the matching fire
              number and year to compare records. A fire may have several outlines or none, and areas and causes can
              differ. Grey outlines show earlier seasons for context. The map simplifies the original geometry at up to
              250 m in BC Albers. The Layers gallery provides independent reference maps. Current season overlays keep
              their own dates as you change the historical year.
            </p>
            <p>
              2026 so far uses a dated BCWS snapshot of every incident classified as Fire, including reports marked Out.
              The total sums available incident sizes. Missing sizes stay blank. A status describes the fire at the time
              of reporting. The incident area does not measure how much ground is still burning. BCWS assigns the fire
              year. The record flags unusual start dates for review.
            </p>
            <p>
              Current shows BC Wildfire Service reports of all sizes with a status other than Out. It checks the service
              on first use. Refresh status requests a new list. If the service is unavailable or incomplete, the last
              dated result remains visible. A read time gives no guarantee that an individual status has changed.
              Consult the official wildfire map for safety information.
            </p>
            <p>
              Satellite uses Hansen/UMD/Google/USGS/NASA Global Forest Change v1.13, CC BY 4.0. The BC chart and map are
              PGMaps estimates from Landsat pixels with over 30% canopy in 2000. Canopy refers to vegetation taller than
              5 m. The source records one year of stand replacement per pixel. Loss can result from fire, harvesting or
              other causes. These histories can overlap. Loss alone cannot establish permanent clearing.
            </p>
            <p>
              BC totals use the WGS84 area of each qualifying native pixel, about 30 m at the equator. We kept mapped
              land at pixel centres inside the NTS mainland and islands through 60° N. Estimates depend on the outline,
              threshold and sensor coverage. Detection methods changed during the series. The last published year is
              2025.
            </p>
            <p>
              For the overview, PGMaps groups native pixels into 1.2–1.6 km cells and rounds cumulative shares of mapped
              land to half a percentage point. Colour indicates the largest increase so far with ties going to the
              earlier year. White highlights the selected year. Small patches can disappear.
            </p>
            <p>
              At zoom 11 or closer, loss colours and the crosshair switch to the source loss-year image without the BC
              boundary or canopy filter. A blank pixel may have no recorded loss or no data. The sidebar still reports
              the BC cell. The year 2000 always shows the overview.
            </p>
          </>
        )}
        {theme === 'energy' && (
          <>
            <h3 className="font-semibold">Several separate inventories</h3>
            <p>
              North American Cooperation on Energy Information plant records cover 2000 through August 2017. The
              renewable and large-plant lists overlap by 25 identical BC rows counted once. Capacity is a power rating.
              Annual generation depends on use. Turbines from NRCan’s 2025 database can belong to those plants, so keep
              the two totals separate.
            </p>
            <p>
              In Plants, turn on Existing grid to add wind turbines and dams to the map. Search covers all visible
              registers. The table lets you choose one register at a time for export. The plant total stays in MW,
              individual turbines report kW and dam heights use metres. The symbols use the published locations.
              Overlapping markers cannot establish an electrical connection.
            </p>
            <p>
              Transmission lines are simplified for display. Length is the sum of published feature lengths, which can
              include parallel or overlapping lines. Dam operation and height follow the December 2026 provincial
              extract.
            </p>
            <p>
              Solar estimates use a south-facing grid-connected system tilted at local latitude. Annual yield in kWh per
              installed kWp uses NRCan’s annual figure. Rounded monthly figures can differ in sum. Distance in metres
              runs from the community marker to the nearest original BC transmission line in BC Albers. Both limits
              include equality.
            </p>
            <p>
              These are 365 sample points. The screen measures neither suitable land nor grid access. Parks in Layers
              are context only. Protected land, terrain and technical feasibility need independent assessment.
            </p>
            <h3 className="font-semibold">Run of river</h3>
            <p>
              BC Hydro listed 17 non-storage hydro agreements of 30 MW or more on 1 April 2026. Fourteen match plant
              locations in the 2017 register. East Toba and Montrose share one agreement. Three other agreements use a
              community marker only. Selecting a shared point cycles through the records. Linked plant and agreement
              cards let you compare the two dates. A contract can cover several plants and specify a different capacity.
            </p>
            <p>
              The line highlights a named Freshwater Atlas stream within 5.5 km of a matched plant. These generalised
              reaches can include inferred channels. The animation helps locate the stream. It gives no information
              about water speed, pipe routes or actual output.
            </p>
            <h3 className="font-semibold">Future projects</h3>
            <p>
              The ten December 2024 awards appear in FY2025. Four May 2026 awards from the 2025 call appear in FY2027.
              Fiscal years end in March. Markers locate the nearest listed communities using NRCan community points and
              the BC Address Geocoder for West Kelowna. Violet marks both calls at one location.
            </p>
            <p>
              The chart assumes every project in the selected calls proceeds. The early and late cases place all 2024
              awards at opposite ends of the call’s eligibility window, October 2028 to October 2031. Those dates apply
              to the call as a whole. The four later awards use the contractual fiscal years in Table 5 of BC Hydro’s
              August filing.
            </p>
            <p>
              Annual estimates assume full delivery. On page 8 of the same filing BC Hydro allows for 30% attrition. For
              the 2025 call that reduces expected annual delivery from 3,493 to about 2,445 GWh by FY2034.
            </p>
          </>
        )}
        <h3 className="font-semibold">Terrain and attribution</h3>
        <p>
          3D terrain uses Terrarium tiles at 1.5× vertical scale. Measure reports horizontal distance or plan area. The
          elevation profile samples the displayed terrain and removes that multiplier. Detail depends on zoom and tile
          availability.
        </p>
        <p>
          Registers compiled 29 December 2026. Contains information licensed under the Open Government Licence – Canada
          and the Open Government Licence – British Columbia. Sources include Natural Resources Canada and the Province
          of British Columbia.
        </p>
        <ul className="space-y-1">
          {[...credits[theme], ...common].map(([label, href]) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </DialogShell>
  )
}
