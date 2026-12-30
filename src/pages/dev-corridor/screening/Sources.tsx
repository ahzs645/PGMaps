import { DialogShell } from '@/components/ui/dialog-shell'
import { km2, type Grid, type Result } from './model'

const bc = 'https://catalogue.data.gov.bc.ca/dataset/'
function Ref({ href, children }: { href: string; children: string }) {
  return (
    <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

export function Sources({ grid, result: r, close }: { grid: Grid; result: Result; close: () => void }) {
  return (
    <DialogShell
      title="Data and method"
      subtitle={'British Columbia · Government layers retrieved ' + grid.date}
      onClose={close}
      expandable
    >
      <div className="space-y-3 px-5 pb-6 text-sm leading-relaxed">
        <h3 className="font-semibold">How to read the layers</h3>
        <p>
          Choose a step or scroll the caption. Layers adds each test above the last. Drag to move, and hold Shift and
          drag, or right-drag, to turn and tilt the layers. On a touch screen a finger turns them until you zoom in. Map
          shows just the current step, with grid north up. Select the uppermost sheet under the pointer or switch to Map
          for a single layer. Select the grid, then use arrow keys to move one kilometre or Shift and an arrow to move
          ten. Home fits the province.
        </p>
        <p>
          Each square covers 1 km² in NAD83 / BC Albers (EPSG:3005). The denominator is {km2(r.area)} with centres in
          the <Ref href={bc + 'af9ceee9-6545-423e-b5f7-75872968704c'}>NTS BC coastline polygons</Ref> tagged mainland or
          island. It includes lakes. Narrow islands, edges and small protected sites can disappear. This is a sampled
          outline, so the total can differ from published areas.
        </p>
        <p>
          All resource choices use the same {km2(r.area - r.unknown)} with complete data. {km2(r.unknown)} are unscored
          and included in the denominator. Gaps by source cover {km2(r.missingPV)} for solar, {km2(r.missingWind)} for
          wind and {km2(r.missingTerrain)} for terrain. They can overlap.
        </p>
        <h3 className="font-semibold">Resources</h3>
        <p>
          Mean wind speed at 100 m comes from the{' '}
          <Ref href="https://globalwindatlas.info/en/download/gis-files">Global Wind Atlas 4.0</Ref>, adapted from DTU
          Wind and Energy Systems, Technical University of Denmark, in partnership with the World Bank Group, with data
          from Vortex and support from ESMAP.{' '}
          <Ref href="https://energydata.info/dataset/global-wind-atlas">Atlas data</Ref> under{' '}
          <Ref href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Ref>. We average the Canadian 0.0025°
          model grid into 1 km cells and round down to 0.1 m/s. These are long-term estimates.
        </p>
        <p>
          <Ref href="https://open.canada.ca/data/en/dataset/8b434ac7-aedb-4698-90df-ba77424a551f">
            NRCan photovoltaic potential
          </Ref>{' '}
          gives annual kilowatt-hours per installed peak kilowatt for south-facing panels tilted at local latitude. The
          2020 map uses historical estimates on a roughly 2 km grid. The screen uses the lower edge of the 100 kWh/kWp
          class at the cell centre. Unclassified or overlapping classes stay unscored.
        </p>
        <p>
          Wind and Solar show each independent test. The resource choice applies from Line reach onward. At these
          thresholds, {km2(r.windy)} meet the wind test and {km2(r.sunny)} meet the solar test. Their overlap covers{' '}
          {km2(r.windy + r.sunny - r.either)}. Either combines them into {km2(r.either)} before distance and exclusions.
        </p>
        <h3 className="font-semibold">Distance and exclusions</h3>
        <p>
          We measure straight-line BC Albers distance from each centre to the nearest segment in{' '}
          <Ref href={bc + '384d551b-dee1-4df8-8148-b3fcf865096a'}>BC Transmission Lines</Ref>. Distances round up to 0.1
          km and stop at 100 km. Line strokes are widened for visibility. A nearby line gives no assurance of capacity,
          access or a connection.
        </p>
        <p>
          The optional{' '}
          <Ref href={bc + '1130248f-f1a3-4956-8b2e-38d29d3e4af7'}>
            BC Parks, Ecological Reserves and Protected Areas
          </Ref>{' '}
          test removes centres in those three provincial designations. It omits national parks, conservancies and
          recreation areas. We apply slope to remaining cells so each removal counts once.
        </p>
        <p>
          Terrain uses <Ref href="https://registry.opendata.aws/terrain-tiles/">Mapzen Terrain Tiles</Ref> on AWS at
          zoom 8. We set negative sea-floor samples to sea level, average heights on a 3 × 3 grid per cell, and average
          slope angles from local gradients. Angles round down to 0.5°. The slope limit is exclusive. Relief is raised
          10× in Layers. The space between sheets has no physical scale.{' '}
          <Ref href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain sources and credits</Ref>
          .
        </p>
        <p>
          Contains information licensed under the{' '}
          <Ref href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</Ref>{' '}
          and the{' '}
          <Ref href="https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61">
            Open Government Licence – British Columbia
          </Ref>
          .
        </p>
        <p>
          Use this regional comparison to frame questions. Land rights, First Nations interests, local access, habitat,
          water, settlements, permits and system costs require separate review.
        </p>
      </div>
    </DialogShell>
  )
}
