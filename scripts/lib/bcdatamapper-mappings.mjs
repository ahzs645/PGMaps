// The public scraper mappings used by the web sync and the Desktop catalogue.
// Private opt-ins, national data, story hosts and PGMaps-owned datasets stay outside this list.
export const contentMappings = [
  ['datascrapers/air/output', '.'],
  ['datascrapers/bc/boundaries/output', 'boundaries'],
  ['datascrapers/bc/tenures/output', 'boundaries'],
]

// Only the reviewed public inventory. Never copy local PDF extracts from the work directory.
export const radioMappings = ['coverage.json', 'kilometres.json', 'references.json'].map((name) => [
  'datascrapers/bc/road-radio/output/' + name,
  'road-radio/' + name,
])
export const publicPathMappings = [
  ...radioMappings,
  ['datascrapers/climate/echoscreen/output', 'echoscreen-climate'],
  // The project's two context layers, published beside the data they are cut from.
  [
    'datascrapers/climate/echoscreen/project-layers/echoscreen_fraser_nechako.geojson',
    'boundaries/BCFWA/echoscreen_fraser_nechako.geojson',
  ],
  [
    'datascrapers/climate/echoscreen/project-layers/echoscreen-northern-health-hospitals.geojson',
    'health/echoscreen-northern-health-hospitals.geojson',
  ],
  ['datascrapers/bc/drone/output', 'bc/drone'],
  ['datascrapers/bc/ecolens/output', 'ecolens'],
  ['datascrapers/bc/laep/output', 'bc/laep'],
  ['datascrapers/bc/mhcca-cvi/output', 'climate-vulnerability'],
  ['datascrapers/climate/climatedata-ca/bc-climate-areas/output', 'climate-areas'],
  ['datascrapers/health/climate-health-vulnerability/output', 'climate-health'],
  ['datascrapers/census/commuting-flows/output', 'commuting'],
  ['datascrapers/manual/output/acknowledgement', 'acknowledgement'],
  ['datascrapers/manual/output/indicators', 'indicators'],
  ['data-sources/healthdata/bc_wait_times/output/bc-wait-specialists.json', 'bc-wait-specialists.json'],
  ['data-sources/healthdata/erstat/output/erstat-hospitals.json', 'erstat-hospitals.json'],
  ['data-sources/healthdata/health_place_registry/health_place_registry.csv', 'health/health-place-registry.csv'],
  [
    'data-sources/healthdata/health_place_registry/health_place_registry.geojson',
    'health/health-place-registry.geojson',
  ],
  ['data-sources/healthdata/health_place_registry/health_place_sites.csv', 'health/health-place-sites.csv'],
  ['data-sources/healthdata/health_place_registry/health_place_sites.geojson', 'health/health-place-sites.geojson'],
  ['data-sources/healthdata/statcan_odhf/output/statcan-odhf-bc.csv', 'health/statcan-odhf-bc.csv'],
  ['data-sources/healthdata/statcan_odhf/output/statcan-odhf-bc.geojson', 'health/statcan-odhf-bc.geojson'],
  ['datascrapers/health/msp-facilities/output/msp-facilities.geojson', 'health/msp-facilities.geojson'],
  [
    'datascrapers/health/msp-facilities/output/msp-facility-geocode-cache.json',
    'health/msp-facility-geocode-cache.json',
  ],
  ['datascrapers/fallout/output', 'fallout'],
  ['datascrapers/citypg/output-boundaries/CityPG', 'boundaries/CityPG'],
  ['datascrapers/bc/environmental-reporting/output/manifest.json', 'bc/environmental-reporting/manifest.json'],
  [
    'datascrapers/bc/environmental-reporting/output/regional_district_environmental_indicators.json',
    'bc/environmental-reporting/regional_district_environmental_indicators.json',
  ],
  [
    'datascrapers/bc/environmental-reporting/output/grizzly_bear_population_units_2018.geojson',
    'boundaries/BCWildlife/grizzly_bear_population_units_2018.geojson',
  ],
  [
    'datascrapers/bc/environmental-reporting/output/aquatic_invasive_species_by_edu.geojson',
    'boundaries/BCEcology/ecological_drainage_units_aquatic_invasive_species.geojson',
  ],
  ['datascrapers/bc/lidar/output/bcts_operating_area_lidar.json', 'bc/lidar/bcts_operating_area_lidar.json'],
  ['datascrapers/bc/snow-survey/output', 'snow-survey'],
  ['datascrapers/bc/assessment/output', 'bc-assessment'],
  ['datascrapers/bc/outdoors/output', 'bc/outdoors'],
  ['datascrapers/transit/output', 'transit'],
  ['datascrapers/icbc/output', 'icbc'],
  ['datascrapers/bc/power/output', 'bc-power'],
  ['datascrapers/bc/wars/output', 'wars'],
  ['datascrapers/bc/traffic/output', 'traffic'],
  ['datascrapers/bc/enmods/output', 'enmods'],
  ['datascrapers/bc/nechako-portal/output', 'nechako-portal'],
  ['datascrapers/ev-charging/output', 'ev-charging'],
  ['datascrapers/open-litter-map/output', 'open-litter-map'],
  ['datascrapers/cell-coverage/output', 'cell-coverage'],
  ['datascrapers/healthyplan-pg/output', 'healthyplan-pg'],
  ['datascrapers/heat-shade/output', 'heat-shade'],
  ['datascrapers/eccc/output', 'aqmap'],
  ['datascrapers/citypg/source/heat-shade/citypg_trees.geojson', 'heat-shade/citypg_trees.geojson'],
  [
    'datascrapers/citypg/source/heat-shade/citypg_park_open_spaces.geojson',
    'heat-shade/citypg_park_open_spaces.geojson',
  ],
  ['datascrapers/citypg/source/heat-shade/citypg_intact_forest.geojson', 'heat-shade/citypg_intact_forest.geojson'],
  [
    'datascrapers/citypg/source/heat-shade/citypg_community_forests.geojson',
    'heat-shade/citypg_community_forests.geojson',
  ],
  [
    'datascrapers/citypg/source/heat-shade/citypg_community_facility.geojson',
    'heat-shade/citypg_community_facility.geojson',
  ],
  [
    'datascrapers/citypg/source/heat-shade/citypg_response_facilities.geojson',
    'heat-shade/citypg_response_facilities.geojson',
  ],
  ['datascrapers/walkability/output', 'walkability'],
  ['datascrapers/walkability/source', 'walkability/source'],
  ['datascrapers/citypg/source/public_gis', 'walkability/source/data/public_gis'],
  [
    'datascrapers/walkability/source/data/supplemental/osm_crossings.geojson',
    'walkability/supplemental/osm_crossings.geojson',
  ],
  [
    'datascrapers/walkability/source/data/supplemental/osm_daycares.geojson',
    'walkability/supplemental/osm_daycares.geojson',
  ],
  [
    'datascrapers/bc/childcare/output/bc_childcare_locations.geojson',
    'walkability/source/data/supplemental/bc_childcare_locations.geojson',
  ],
  [
    'datascrapers/bc/childcare/output/bc_childcare_locations.geojson',
    'walkability/supplemental/bc_childcare_locations.geojson',
  ],
  ['datascrapers/bc/early-learning-boundaries/output/BCSchoolDistricts', 'boundaries/BCSchoolDistricts'],
  ['datascrapers/bc/early-learning-boundaries/output/index.json', 'bc/early-learning-boundaries/index.json'],
  [
    'datascrapers/bc/early-learning-boundaries/output/audit-report.json',
    'bc/early-learning-boundaries/audit-report.json',
  ],
  [
    'datascrapers/transit/source/intercity_bus_stops.geojson',
    'walkability/source/data/supplemental/intercity_bus_stops.geojson',
  ],
  ['datascrapers/transit/source/intercity_bus_stops.geojson', 'walkability/supplemental/intercity_bus_stops.geojson'],
  [
    'datascrapers/transit/source/bc_transit_pg_stops.geojson',
    'walkability/source/data/supplemental/bc_transit_pg_stops.geojson',
  ],
  [
    'datascrapers/walkability/source/data/supplemental/report_class3_crosswalks_geocoded.geojson',
    'walkability/supplemental/report_class3_crosswalks_geocoded.geojson',
  ],
  [
    'datascrapers/walkability/source/mobility_reconstruction/missing_poi_supplement.geojson',
    'walkability/supplemental/missing_poi_supplement.geojson',
  ],
  [
    'datascrapers/walkability/source/mobility_reconstruction/public_mobility_index_asset_scores.csv',
    'walkability/assets/public_mobility_index_asset_scores.csv',
  ],
  [
    'datascrapers/walkability/source/mobility_reconstruction/prioritization/asset_priority_ranked.csv',
    'walkability/assets/asset_priority_ranked.csv',
  ],
  [
    'datascrapers/walkability/source/mobility_reconstruction/prioritization/asset_priority_with_costs.csv',
    'walkability/assets/asset_priority_with_costs.csv',
  ],
  ['datascrapers/bc/flood/output', 'flood'],
  ['datascrapers/food-health/output/water', 'water'],
  ['datascrapers/food-health/output/geocoding', 'geocoding'],
  ['datascrapers/food-health/output/restaurants.json', 'restaurants.json'],
  ['datascrapers/food-health/output/restaurant-classifications.json', 'restaurant-classifications.json'],
  ['datascrapers/food-health/output/restaurant-location-overrides.json', 'restaurant-location-overrides.json'],
  ['datascrapers/bc/indigenous/snapshot', 'indigenous'],
  // Only the geojson map layers — not the multi-MB scraper state (nuxt-state.json, grants, source html).
  ['datascrapers/fpcc/output/language-geo.geojson', 'fpcc/language-geo.geojson'],
  ['datascrapers/fpcc/output/community-geo.geojson', 'fpcc/community-geo.geojson'],
  ['datascrapers/fpcc/output/placename-geo.geojson', 'fpcc/placename-geo.geojson'],
  ['datascrapers/native-land/snapshot', 'native-land'],
]

export const optionalPathMappings = [
  ['datascrapers/environmental-burden/output/bc-enviro-screen', 'environmental-burden/bc-enviro-screen'],
  ['datascrapers/health/phsa-community-health/output', 'health/phsa-community-health'],
  ['datascrapers/health/bccdc-chronic-disease-tableau/output', 'health/bccdc-chronic-disease-tableau'],
]

export const skippedSourcePaths = new Set([
  // The walkability snapshot can contain an older childcare supplement. The
  // authoritative BC childcare scraper output is copied to the same public path
  // later in pathMappings.
  'datascrapers/walkability/output/supplemental/bc_childcare_locations.geojson',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/large',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/compact/canue-postal-aggregates',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/compact/traffic-data-program/tms-site-report-pdfs',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/compact/traffic-data-program/utv-segment-report-pdfs',
  'datascrapers/census/output/bcenviroscreen-census-lha/raw',
  // Rebuild inputs remain in bcdatamapper; only the derived application data ships.
  'datascrapers/eccc/output/modelled-pm25-raster-tiles.tar.gz',
])

export const skippedSourcePrefixes = [
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/large/',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/compact/canue-postal-aggregates/',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/compact/traffic-data-program/tms-site-report-pdfs/',
  'datascrapers/environmental-burden/output/bc-enviro-screen/raw-rebuild-seed/compact/traffic-data-program/utv-segment-report-pdfs/',
  'datascrapers/census/output/bcenviroscreen-census-lha/raw/',
]

export const releaseMapping = [
  'datascrapers/environmental-burden/bcenviroscreen/release-snapshot',
  'environmental-burden/bc-enviro-screen/release',
]
