# B.C. air-monitoring visualization

The air-quality dashboard at `/dev/gov/air` recreates the maps, graphs, table and widgets of
[bcgov/air-monitoring-visualization](https://github.com/bcgov/air-monitoring-visualization)
(Province of British Columbia), reviewed at commit `e4e8987` (14 March 2023). That project is
licensed under the Apache License, Version 2.0: <https://www.apache.org/licenses/LICENSE-2.0>.

What is taken from it, as data:

- each map's class breaks, colours, objectives and legend notes (`views.ts`);
- the AQHI colour scale and the health messages of its AQHI modal (`views.ts`), which the source
  credits to Environment and Climate Change Canada;
- the six Lower Mainland AQHI sub-area outlines in `readings/MetroVan_Project.kml`, rounded to five
  decimals (`metroVancouverAreas.ts`).

No source code is copied. The pages are written anew in TypeScript and React on PGMaps' shared
GeoToolkit controls: one map for the twelve views, a history chart in place of the d3 graphs,
the shared table in place of the AQHI table and one card component in place of the three widgets.
Columns are read by name, never by position.

The readings themselves are the Province's unverified hourly air-quality data
([catalogue record](https://catalogue.data.gov.bc.ca/dataset/01867404-ba2a-470e-94b7-0604607cfa30)) and
station list ([catalogue record](https://catalogue.data.gov.bc.ca/dataset/7fd21841-b133-4f39-b9b2-6bfa34a7cf6c)),
both under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc).
They are read at run time and never stored in this repository.
