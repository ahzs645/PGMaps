# Notice: bcgov/harvest-restrictions

`sources.ts`, `overlay.ts` and `read.ts` in this folder port parts of
[bcgov/harvest-restrictions](https://github.com/bcgov/harvest-restrictions), read on 20 December 2026
(default branch, shallow clone):

- `sources.json`: the 48 land designation sources, their order, queries, name fields and harvest
  restriction classes (ported as the table in `sources.ts`);
- `sql/setup.sql`: the harvest restriction class names and the land view (`harvest_restrictions_land`);
- `sql/overlay.sql`: the overlay that ranks overlapping designations and keeps every one of them in
  ordered lists (re-expressed as successive splits of the footprint in `overlay.ts`);
- `sql/harvest_restrictions.sql`, `sql/land_designations.sql`: the area summaries by class and type.

Copyright Province of British Columbia. Licensed under the Apache License, Version 2.0 (the
"License"); you may not use these files except in compliance with the License. You may obtain a copy of
the License at http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed
to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.

Changes made in PGMaps: translated from Python and PostgreSQL/PostGIS to TypeScript over JSTS; sources
are read from DataBC's public WFS by the footprint's own polygons rather than downloaded
province-wide; the seven file-based sources (including the land base) are not read and are reported as
such; the footprint stands in for the land base; primary keys left to `bcdata` are named from each
layer's DescribeFeatureType; the `for_rec_site` query also asks for DataBC's current spellings of the
recreation project types (`AMENDED_QUERIES`). Every change is listed in the header of the file it is in.

The province's published layer (Forest Harvesting Restrictions, BC Data Catalogue, licence "Access
Only") is not redistributed: it was read locally once to compare this port with it
(`docs/research/bcgov-restrictions.md`). The DataBC layers read at run time are published under the
Open Government Licence – British Columbia.
